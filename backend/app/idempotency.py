"""
Idempotence des ecritures (fondation du mode hors ligne).

Un poste hors ligne met ses operations en file d'attente puis les rejoue au retour du reseau.
Une coupure peut survenir APRES que le serveur a traite l'operation mais AVANT que le poste
recoive la reponse: sans protection, le rejeu creerait un doublon (vente, note, constantes...).

Contrat: toute requete d'ecriture (POST/PUT/PATCH/DELETE) authentifiee portant l'en-tete
`Idempotency-Key: <identifiant unique genere par le poste>` est executee AU PLUS UNE FOIS par
utilisateur. Un rejeu renvoie la reponse d'origine (meme statut, meme corps) avec l'en-tete
`Idempotent-Replay: true`. Une meme cle reutilisee pour une autre methode/route est refusee (422);
une requete identique encore en cours de traitement recoit 409 (le poste reessaiera).
Les reponses 5xx ne sont pas memorisees: l'operation peut etre rejouee.
"""
import hashlib
import logging
import re
from datetime import timedelta

from sqlalchemy.exc import IntegrityError
from starlette.responses import JSONResponse, Response

from app.database import SessionLocal
from app.models import IdempotencyKey
from app.security import decode_access_token
from app.timeutils import utcnow

logger = logging.getLogger("lgp.idempotency")
_KEY = re.compile(r"^[A-Za-z0-9_\-:.]{8,100}$")
_WRITE = {"POST", "PUT", "PATCH", "DELETE"}
MAX_STORED_BODY = 256 * 1024
RETENTION = timedelta(days=14)


class IdempotencyMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] not in _WRITE:
            await self.app(scope, receive, send)
            return
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        key = headers.get("idempotency-key")
        if not key:
            await self.app(scope, receive, send)
            return
        if not _KEY.match(key):
            await JSONResponse({"detail": "Idempotency-Key invalide"}, status_code=422)(scope, receive, send)
            return
        auth = headers.get("authorization", "")
        payload = decode_access_token(auth[7:]) if auth.lower().startswith("bearer ") else None
        user_id = (payload or {}).get("sub")
        if not user_id:  # non authentifie: l'endpoint repondra 401 normalement
            await self.app(scope, receive, send)
            return

        fingerprint = hashlib.sha256(f"{scope['method']} {scope['path']}".encode()).hexdigest()
        existing = _claim(user_id, key, fingerprint)
        if isinstance(existing, Response):
            await existing(scope, receive, send)
            return

        captured = {"status": 500, "headers": [], "body": bytearray(), "too_big": False}

        async def capture(message):
            if message["type"] == "http.response.start":
                captured["status"] = message["status"]
                captured["headers"] = list(message.get("headers", []))
            elif message["type"] == "http.response.body":
                if len(captured["body"]) + len(message.get("body", b"")) > MAX_STORED_BODY:
                    captured["too_big"] = True
                else:
                    captured["body"] += message.get("body", b"")
            await send(message)

        try:
            await self.app(scope, receive, capture)
        except BaseException:
            _release(user_id, key)
            raise
        if captured["status"] >= 500 or captured["too_big"]:
            _release(user_id, key)
        else:
            ctype = next((v.decode("latin-1") for k, v in captured["headers"] if k.lower() == b"content-type"), "application/json")
            _complete(user_id, key, captured["status"], bytes(captured["body"]).decode("utf-8", "replace"), ctype)


def _claim(user_id: str, key: str, fingerprint: str):
    """Reserve la cle. Renvoie None (executer), ou une Response a renvoyer telle quelle."""
    with SessionLocal() as db:
        try:
            db.query(IdempotencyKey).filter(IdempotencyKey.created_at < utcnow() - RETENTION).delete()
            db.add(IdempotencyKey(user_id=user_id, key=key, fingerprint=fingerprint))
            db.commit()
            return None
        except IntegrityError:
            db.rollback()
        row = db.query(IdempotencyKey).filter(IdempotencyKey.user_id == user_id, IdempotencyKey.key == key).first()
        if row is None:  # supprimee entre-temps (echec 5xx d'un autre appel): reessayer plus tard
            return JSONResponse({"detail": "Opération en cours, réessayez."}, status_code=409)
        if row.fingerprint != fingerprint:
            return JSONResponse({"detail": "Cette clé d'idempotence a déjà servi pour une autre opération."}, status_code=422)
        if row.response_status is None:
            return JSONResponse({"detail": "Opération en cours de traitement, réessayez."}, status_code=409,
                                headers={"Retry-After": "2"})
        return Response(content=row.response_body or "", status_code=row.response_status,
                        media_type=row.content_type or "application/json", headers={"Idempotent-Replay": "true"})


def _complete(user_id, key, status_code, body, ctype):
    try:
        with SessionLocal() as db:
            db.query(IdempotencyKey).filter(IdempotencyKey.user_id == user_id, IdempotencyKey.key == key).update(
                {"response_status": status_code, "response_body": body, "content_type": ctype[:100]})
            db.commit()
    except Exception:  # noqa: BLE001
        logger.exception("Idempotence: enregistrement de la reponse impossible")


def _release(user_id, key):
    try:
        with SessionLocal() as db:
            db.query(IdempotencyKey).filter(IdempotencyKey.user_id == user_id, IdempotencyKey.key == key,
                                            IdempotencyKey.response_status.is_(None)).delete()
            db.commit()
    except Exception:  # noqa: BLE001
        logger.exception("Idempotence: liberation de la cle impossible")
