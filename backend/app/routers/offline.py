"""
Support du mode hors ligne (poste desktop).

Cle de secours: le coffre local d'un agent est chiffre par une cle maitresse protegee par son PIN.
Si l'agent oublie son PIN, ses operations non synchronisees ne doivent JAMAIS etre perdues. Une
seconde enveloppe de la cle maitresse est donc scellee avec un secret de secours que le serveur
sait recalculer (HMAC de l'identifiant utilisateur) et ne delivre qu'a l'agent authentifie par son
mot de passe. Le serveur ne stocke ni ne voit le coffre: il ne peut rien dechiffrer sans le poste.
"""
import base64
import hashlib
import hmac

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.deps import get_current_user
from app.models import AuditLog, User, UserRole
from app.ratelimit import rate_limit

router = APIRouter(prefix="/offline", tags=["hors-ligne"])


@router.get("/recovery-secret", dependencies=[Depends(rate_limit("offline-secret", 20, 3600))])
def recovery_secret(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    if current_user.role in (UserRole.PATIENT, UserRole.SUPER_ADMIN):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès refusé")
    key = get_settings().jwt_secret_key.encode()
    secret = hmac.new(key, f"offline-recovery-v1:{current_user.id}".encode(), hashlib.sha256).digest()
    db.add(AuditLog(user_id=current_user.id, establishment_id=current_user.establishment_id,
                    action="offline_recovery_secret_issued", details="Secret de secours du coffre hors ligne délivré"))
    db.commit()
    return {"secret": base64.b64encode(secret).decode(), "version": 1}
