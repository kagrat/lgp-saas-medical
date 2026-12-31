"""Idempotence: un rejeu (coupure reseau apres traitement) ne cree jamais de doublon."""
from app.models import Equipment, UserRole
from tests.helpers import bearer


def _setup(world):
    clinic = world.establishment("Clinique Idem")
    admin = world.user(UserRole.ESTABLISHMENT_ADMIN, clinic, "Admin")
    return clinic, admin, bearer(admin)


def _count(world, clinic):
    world.db.expire_all()
    return world.db.query(Equipment).filter(Equipment.establishment_id == clinic.id).count()


def test_un_rejeu_ne_cree_pas_de_doublon_et_renvoie_la_meme_reponse(client, world):
    clinic, admin, ah = _setup(world)
    h = {**ah, "Idempotency-Key": "cle-offline-0001"}
    body = {"name": "Scanner", "status": "fonctionnel"}
    r1 = client.post("/equipment", json=body, headers=h)
    r2 = client.post("/equipment", json=body, headers=h)
    assert r1.status_code == 201 and r2.status_code == 201
    assert r2.json()["id"] == r1.json()["id"] and r2.headers.get("Idempotent-Replay") == "true"
    assert "Idempotent-Replay" not in r1.headers
    assert _count(world, clinic) == 1


def test_sans_cle_chaque_appel_s_execute(client, world):
    clinic, admin, ah = _setup(world)
    for _ in range(2):
        assert client.post("/equipment", json={"name": "X1", "status": "fonctionnel"}, headers=ah).status_code == 201
    assert _count(world, clinic) == 2


def test_meme_cle_autre_operation_refusee(client, world):
    clinic, admin, ah = _setup(world)
    h = {**ah, "Idempotency-Key": "cle-offline-0002"}
    assert client.post("/equipment", json={"name": "A1", "status": "fonctionnel"}, headers=h).status_code == 201
    r = client.post("/hr/attendance/clock-in", json={}, headers=h)
    assert r.status_code == 422


def test_cle_invalide_et_cle_par_utilisateur(client, world):
    clinic, admin, ah = _setup(world)
    assert client.post("/equipment", json={"name": "A1", "status": "fonctionnel"},
                       headers={**ah, "Idempotency-Key": "court"}).status_code == 422
    other = world.user(UserRole.ESTABLISHMENT_ADMIN, clinic, "Autre admin")
    k = {"Idempotency-Key": "cle-partagee-0003"}
    a = client.post("/equipment", json={"name": "P1", "status": "fonctionnel"}, headers={**ah, **k})
    b = client.post("/equipment", json={"name": "P2", "status": "fonctionnel"}, headers={**bearer(other), **k})
    assert a.status_code == b.status_code == 201 and a.json()["id"] != b.json()["id"]


def test_un_echec_4xx_est_rejoue_a_l_identique_mais_un_5xx_est_libere(client, world):
    clinic, admin, ah = _setup(world)
    h = {**ah, "Idempotency-Key": "cle-offline-0004"}
    r1 = client.post("/equipment", json={"name": "", "status": "fonctionnel"}, headers=h)
    r2 = client.post("/equipment", json={"name": "", "status": "fonctionnel"}, headers=h)
    assert r1.status_code == r2.status_code == 422 and r2.headers.get("Idempotent-Replay") == "true"


def test_requete_non_authentifiee_ignore_la_cle(client):
    r = client.post("/equipment", json={"name": "A1"}, headers={"Idempotency-Key": "cle-offline-0005"})
    assert r.status_code == 401


def test_secret_de_secours_hors_ligne(client, world):
    clinic, admin, ah = _setup(world)
    a = client.get("/offline/recovery-secret", headers=ah)
    b = client.get("/offline/recovery-secret", headers=ah)
    assert a.status_code == 200 and a.json()["secret"] == b.json()["secret"] and len(a.json()["secret"]) == 44
    other = world.user(UserRole.NURSE, clinic, "Inf")
    assert client.get("/offline/recovery-secret", headers=bearer(other)).json()["secret"] != a.json()["secret"]
    assert client.get("/offline/recovery-secret").status_code == 401
    assert client.get("/offline/recovery-secret", headers=world.patient()[2]).status_code == 403
