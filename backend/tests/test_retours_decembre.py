"""
Retours finaux de M. Faustin (decembre): cloche patient, rendez-vous de suivi par le medecin,
hopital + medecin sur les rendez-vous, historique du patient, suivi de commande automatique,
commande avec ordonnance sans ressaisie, alertes de messages.
"""
import datetime

import pytest

from app.models import (
    AppointmentStatus, DeliveryMode, DoctorAvailability, EstablishmentType, Message, MessageSenderRole, Notification,
    PharmacyReservation, PharmacyReservationStatusHistory, ReservationStatus, UserRole, LabTestRequest,
)
from app.timeutils import utcnow
from tests.helpers import TINY_PNG_DATA_URL, bearer, uid


def _next_monday_at(hour):
    d = utcnow().date() + datetime.timedelta(days=1)
    while d.weekday() != 0:
        d += datetime.timedelta(days=1)
    return datetime.datetime.combine(d, datetime.time(hour, 0))


@pytest.fixture()
def cabinet(world):
    """Un hopital, un medecin disponible le lundi 8h-12h (creneaux de 30 min) et un patient qu'il a deja vu."""
    clinic = world.establishment("Hôpital Saint-Jean")
    du, doctor, dh = world.doctor(clinic, "Dr Mensah")
    world.db.add(DoctorAvailability(id=uid(), doctor_id=doctor.id, day_of_week=0,
                                    start_time=datetime.time(8, 0), end_time=datetime.time(12, 0), slot_duration_minutes=30))
    world.db.commit()
    pu, patient, ph = world.patient("Awa Patiente")
    world.appointment(clinic, doctor, patient, when=utcnow() - datetime.timedelta(days=1), status=AppointmentStatus.COMPLETED)
    return clinic, du, doctor, dh, pu, patient, ph


# ------------------------------------------------------------------ rendez-vous de suivi
def test_le_medecin_programme_un_suivi_visible_chez_le_patient(client, world, cabinet):
    clinic, du, doctor, dh, pu, patient, ph = cabinet
    start = _next_monday_at(9)
    r = client.post("/appointments/follow-up", json={"patient_id": patient.id, "scheduled_at": start.isoformat()}, headers=dh)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["doctor_name"] == "Dr Mensah" and body["establishment_name"] == "Hôpital Saint-Jean"
    assert body["duration_minutes"] == 30 and body["status"] == "confirmed"

    mine = client.get("/appointments/mine", headers=ph).json()
    upcoming = [a for a in mine if a["id"] == body["id"]]
    assert upcoming and upcoming[0]["establishment_name"] == "Hôpital Saint-Jean" and upcoming[0]["doctor_name"] == "Dr Mensah"

    bell = client.get("/notifications/mine", headers=ph).json()
    assert bell and bell[0]["title"] == "Rendez-vous de suivi programmé"
    assert "Dr Mensah" in bell[0]["message"] and "Hôpital Saint-Jean" in bell[0]["message"]
    assert bell[0]["appointment_id"] == body["id"]


def test_le_suivi_refuse_creneau_occupe_hors_planning_ou_passe(client, world, cabinet):
    clinic, du, doctor, dh, pu, patient, ph = cabinet
    start = _next_monday_at(9)
    assert client.post("/appointments/follow-up", json={"patient_id": patient.id, "scheduled_at": start.isoformat()}, headers=dh).status_code == 201
    # meme creneau: deja pris
    assert client.post("/appointments/follow-up", json={"patient_id": patient.id, "scheduled_at": start.isoformat()}, headers=dh).status_code == 409
    # hors horaires (7h), minute qui n'est pas un creneau, jour sans horaire, passe
    for bad in (_next_monday_at(7), start.replace(minute=10), start + datetime.timedelta(days=1), utcnow() - datetime.timedelta(days=3)):
        r = client.post("/appointments/follow-up", json={"patient_id": patient.id, "scheduled_at": bad.isoformat()}, headers=dh)
        assert r.status_code == 409, bad


def test_le_suivi_exige_un_lien_reel_avec_le_patient(client, world, cabinet):
    clinic, du, doctor, dh, pu, patient, ph = cabinet
    _, stranger, sh = world.patient("Inconnu")
    r = client.post("/appointments/follow-up", json={"patient_id": stranger.id, "scheduled_at": _next_monday_at(9).isoformat()}, headers=dh)
    assert r.status_code == 403
    assert client.post("/appointments/follow-up", json={"patient_id": uid(), "scheduled_at": _next_monday_at(9).isoformat()}, headers=dh).status_code == 404


def test_le_suivi_est_reserve_aux_medecins(client, world, cabinet):
    clinic, du, doctor, dh, pu, patient, ph = cabinet
    _, secretary_h = world.staff(UserRole.SECRETARY, clinic)
    payload = {"patient_id": patient.id, "scheduled_at": _next_monday_at(9).isoformat()}
    assert client.post("/appointments/follow-up", json=payload, headers=ph).status_code == 403
    assert client.post("/appointments/follow-up", json=payload, headers=secretary_h).status_code == 403
    assert client.post("/appointments/follow-up", json=payload).status_code in (401, 403)


def test_le_medecin_du_suivi_est_toujours_celui_qui_est_connecte(client, world, cabinet):
    """Un autre medecin ne peut pas programmer a la place du premier: le client ne choisit jamais le medecin."""
    clinic, du, doctor, dh, pu, patient, ph = cabinet
    _, other_doctor, oh = world.doctor(clinic, "Dr Autre")
    r = client.post("/appointments/follow-up", json={"patient_id": patient.id, "doctor_id": doctor.id,
                                                      "scheduled_at": _next_monday_at(9).isoformat()}, headers=oh)
    assert r.status_code == 403, "le Dr Autre n'a jamais vu ce patient"


# ------------------------------------------------------------------ cloche du patient
def test_la_cloche_patient_est_privee_et_marquable_comme_lue(client, world, cabinet):
    clinic, du, doctor, dh, pu, patient, ph = cabinet
    client.post("/appointments/follow-up", json={"patient_id": patient.id, "scheduled_at": _next_monday_at(10).isoformat()}, headers=dh)
    _, other, oh = world.patient("Autre patient")
    assert client.get("/notifications/mine", headers=oh).json() == []
    # le personnel ne voit pas les notifications du patient
    assert all(n["title"] != "Rendez-vous de suivi programmé" for n in client.get("/notifications/establishment", headers=dh).json())
    nid = client.get("/notifications/mine", headers=ph).json()[0]["id"]
    assert client.patch(f"/notifications/mine/{nid}/read", headers=oh).status_code == 404
    assert client.patch(f"/notifications/mine/{nid}/read", headers=ph).json()["is_read"] is True
    assert client.patch("/notifications/mine/pas-un-uuid/read", headers=ph).status_code == 404
    assert client.post("/notifications/mine/read-all", headers=ph).status_code == 204
    assert client.get("/notifications/mine", headers=dh).status_code == 403


def test_annulation_et_report_par_le_personnel_previennent_le_patient(client, world, cabinet):
    clinic, du, doctor, dh, pu, patient, ph = cabinet
    appt = world.appointment(clinic, doctor, patient, when=utcnow() + datetime.timedelta(days=3))
    secretary, sh = world.staff(UserRole.SECRETARY, clinic)
    assert client.post(f"/appointments/{appt.id}/cancel", headers=sh).status_code == 200
    titles = [n["title"] for n in client.get("/notifications/mine", headers=ph).json()]
    assert "Rendez-vous annulé" in titles
    before = len(titles)
    appt2 = world.appointment(clinic, doctor, patient, when=utcnow() + datetime.timedelta(days=4))
    assert client.post(f"/appointments/{appt2.id}/cancel", headers=ph).status_code == 200  # le patient annule lui-meme
    assert len(client.get("/notifications/mine", headers=ph).json()) == before, "pas d'alerte pour sa propre annulation"


# ------------------------------------------------------------------ historique
def test_historique_resiste_aux_lignes_anciennes_incompletes(client, world, cabinet):
    # Anciennes lignes sans statut ni date de creation: pas d'erreur 500, la page reste lisible.
    from sqlalchemy import text
    clinic, du, doctor, dh, pu, patient, ph = cabinet
    pharmacy = world.establishment("Pharmacie Ancienne", EstablishmentType.PHARMACIE)
    rid = uid()
    world.db.add(PharmacyReservation(id=rid, establishment_id=pharmacy.id, patient_id=patient.id, delivery_mode=DeliveryMode.PICKUP))
    world.db.commit()
    world.db.execute(text("UPDATE pharmacy_reservations SET status = NULL, created_at = NULL WHERE id = :i"), {"i": rid})
    world.db.commit()
    r = client.get("/patients/me/history", headers=ph)
    assert r.status_code == 200
    assert r.json()["total"] >= 1


def test_historique_du_patient_quoi_quand_chez_qui(client, world, cabinet):
    clinic, du, doctor, dh, pu, patient, ph = cabinet
    pharmacy = world.establishment("Pharmacie du Centre", EstablishmentType.PHARMACIE)
    lab = world.establishment("Labo Central", EstablishmentType.LABORATOIRE)
    world.db.add(PharmacyReservation(id=uid(), establishment_id=pharmacy.id, patient_id=patient.id,
                                     delivery_mode=DeliveryMode.PICKUP, status=ReservationStatus.DELIVERED,
                                     created_at=utcnow() - datetime.timedelta(hours=5)))
    world.db.add(LabTestRequest(id=uid(), establishment_id=lab.id, patient_id=patient.id, test_name="NFS",
                                created_at=utcnow() - datetime.timedelta(hours=2)))
    world.db.commit()
    h = client.get("/patients/me/history", headers=ph).json()
    assert h["total"] == 3
    by_kind = {i["kind"]: i for i in h["items"]}
    assert by_kind["appointment"]["doctor_name"] == "Dr Mensah" and by_kind["appointment"]["establishment_name"] == "Hôpital Saint-Jean"
    assert by_kind["pharmacy_order"]["establishment_name"] == "Pharmacie du Centre" and by_kind["pharmacy_order"]["reference"].startswith("CMD-")
    assert by_kind["lab_test"]["title"] == "NFS" and by_kind["lab_test"]["establishment_name"] == "Labo Central"
    dates = [i["occurred_at"] for i in h["items"]]
    assert dates == sorted(dates, reverse=True)


def test_historique_isole_et_pagine(client, world, cabinet):
    clinic, du, doctor, dh, pu, patient, ph = cabinet
    for i in range(5):
        world.appointment(clinic, doctor, patient, when=utcnow() - datetime.timedelta(days=10 + i), status=AppointmentStatus.COMPLETED)
    p1 = client.get("/patients/me/history", params={"limit": 2}, headers=ph).json()
    p2 = client.get("/patients/me/history", params={"limit": 2, "offset": 2}, headers=ph).json()
    assert p1["total"] == 6 and len(p1["items"]) == 2 and p1["items"][0] != p2["items"][0]
    for bad in ({"limit": 0}, {"limit": 51}, {"offset": -1}):
        assert client.get("/patients/me/history", params=bad, headers=ph).status_code == 422
    _, other, oh = world.patient("Autre")
    assert client.get("/patients/me/history", headers=oh).json()["total"] == 0
    assert client.get("/patients/me/history", headers=dh).status_code == 403


# ------------------------------------------------------------------ pharmacie
@pytest.fixture()
def pharmacy_world(world):
    pharmacy = world.establishment("Pharmacie du Centre", EstablishmentType.PHARMACIE)
    pharmacist, phh = world.staff(UserRole.PHARMACIST, pharmacy)
    pu, patient, ph = world.patient("Awa Patiente", phone="+22990000001")
    return pharmacy, pharmacist, phh, pu, patient, ph


def _order(world, pharmacy, patient, mode, status):
    r = PharmacyReservation(id=uid(), establishment_id=pharmacy.id, patient_id=patient.id, delivery_mode=mode, status=status)
    world.db.add(r)
    world.db.commit()
    return r


def test_livraison_confirmee_et_payee_passe_automatiquement_a_prete(client, world, pharmacy_world):
    pharmacy, pharmacist, phh, pu, patient, ph = pharmacy_world
    order = _order(world, pharmacy, patient, DeliveryMode.DELIVERY, ReservationStatus.CONFIRMED)
    r = client.post(f"/pharmacy/reservations/{order.id}/pay", headers=ph)
    assert r.status_code == 200 and r.json()["status"] == "ready" and r.json()["is_paid"] is True
    notes = [h.note for h in world.db.query(PharmacyReservationStatusHistory).filter_by(reservation_id=order.id)]
    assert any("automatique" in (n or "") for n in notes)
    titles = [n["title"] for n in client.get("/notifications/mine", headers=ph).json()]
    assert "Ta commande est prête" in titles
    assert client.post(f"/pharmacy/reservations/{order.id}/pay", headers=ph).status_code == 409, "pas de double paiement"


def test_retrait_sur_place_ne_saute_aucune_etape(client, world, pharmacy_world):
    pharmacy, pharmacist, phh, pu, patient, ph = pharmacy_world
    order = _order(world, pharmacy, patient, DeliveryMode.PICKUP, ReservationStatus.CONFIRMED)
    assert client.post(f"/pharmacy/reservations/{order.id}/pay", headers=ph).status_code == 422
    world.db.refresh(order)
    assert order.status == ReservationStatus.CONFIRMED
    ok = client.patch(f"/pharmacy/reservations/{order.id}/status", json={"status": "preparing"}, headers=phh)
    assert ok.status_code == 200 and ok.json()["status"] == "preparing"
    bad = client.patch(f"/pharmacy/reservations/{order.id}/status", json={"status": "out_for_delivery"}, headers=phh)
    assert bad.status_code == 422 and "retirer" in bad.json()["detail"]
    assert client.patch(f"/pharmacy/reservations/{order.id}/status", json={"status": "ready"}, headers=phh).status_code == 200
    titles = [n["title"] for n in client.get("/notifications/mine", headers=ph).json()]
    assert "Ta commande est en préparation" in titles and "Ta commande est prête" in titles


def test_livraison_en_cours_reste_possible_apres_le_passage_a_prete(client, world, pharmacy_world):
    pharmacy, pharmacist, phh, pu, patient, ph = pharmacy_world
    order = _order(world, pharmacy, patient, DeliveryMode.DELIVERY, ReservationStatus.CONFIRMED)
    client.post(f"/pharmacy/reservations/{order.id}/pay", headers=ph)
    assert client.patch(f"/pharmacy/reservations/{order.id}/status", json={"status": "out_for_delivery"}, headers=phh).json()["status"] == "out_for_delivery"
    assert client.patch(f"/pharmacy/reservations/{order.id}/status", json={"status": "delivered"}, headers=phh).json()["status"] == "delivered"


def _rx(client, pharmacy, headers, **kw):
    payload = {"establishment_id": pharmacy.id, "delivery_mode": "pickup", "prescription_image": TINY_PNG_DATA_URL}
    payload.update(kw)
    return client.post("/pharmacy/reservations/with-prescription", json=payload, headers=headers)


def test_commande_avec_ordonnance_sans_ressaisir_nom_ni_numero(client, world, pharmacy_world):
    pharmacy, pharmacist, phh, pu, patient, ph = pharmacy_world
    r = _rx(client, pharmacy, ph, delivery_mode="delivery")
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["patient_name"] == "Awa Patiente" and body["patient_phone"] == "+22990000001"
    assert body["patient_id"] == patient.id and body["status"] == "pending" and body["delivery_mode"] == "delivery"
    assert body["guest_prescription_image"] and body["is_guest_order"] is False and body["items"] == []
    # le pharmacien voit la photo et peut y ajouter ses lignes (meme circuit que sans compte)
    assert any(o["id"] == body["id"] for o in client.get("/pharmacy/reservations/establishment", headers=phh).json())
    assert any(o["id"] == body["id"] for o in client.get("/pharmacy/reservations/mine", headers=ph).json())


def test_commande_avec_ordonnance_refus_et_plafond(client, world, pharmacy_world):
    pharmacy, pharmacist, phh, pu, patient, ph = pharmacy_world
    clinic = world.establishment("Clinique")
    assert _rx(client, clinic, ph).status_code == 404, "pas une pharmacie"
    assert _rx(client, pharmacy, ph, prescription_image="data:text/html;base64,PHNjcmlwdD4=").status_code == 422
    assert _rx(client, pharmacy, ph, prescription_image="n'importe quoi").status_code == 422
    assert _rx(client, pharmacy, ph, delivery_mode="drone").status_code == 422
    assert client.post("/pharmacy/reservations/with-prescription", json={"establishment_id": pharmacy.id, "prescription_image": TINY_PNG_DATA_URL}).status_code in (401, 403)
    assert _rx(client, pharmacy, phh).status_code == 403, "reserve aux patients"
    assert [_rx(client, pharmacy, ph).status_code for _ in range(10)] == [201] * 10
    assert _rx(client, pharmacy, ph).status_code == 429


# ------------------------------------------------------------------ messages
def test_message_du_personnel_alerte_le_patient_sans_exposer_le_contenu(client, world, pharmacy_world):
    pharmacy, pharmacist, phh, pu, patient, ph = pharmacy_world
    _order(world, pharmacy, patient, DeliveryMode.PICKUP, ReservationStatus.PENDING)
    for text in ("Bonjour, votre ordonnance est illisible", "Pouvez-vous la renvoyer ?"):
        assert client.post(f"/messages/establishment/conversation/{patient.id}", json={"content": text}, headers=phh).status_code == 201
    bell = client.get("/notifications/mine", headers=ph).json()
    msgs = [n for n in bell if n["notification_type"] == "patient_message"]
    assert len(msgs) == 1, "deux messages d'affilee = une seule alerte non lue"
    assert "illisible" not in str(bell) and "renvoyer" not in str(bell)


def test_message_du_patient_alerte_le_guichet_de_la_pharmacie(client, world, pharmacy_world):
    pharmacy, pharmacist, phh, pu, patient, ph = pharmacy_world
    _order(world, pharmacy, patient, DeliveryMode.PICKUP, ReservationStatus.PENDING)
    r = client.post(f"/messages/conversation/{pharmacy.id}", json={"content": "Ma commande est-elle prête ?"}, headers=ph)
    assert r.status_code == 201, r.text
    bell = client.get("/notifications/establishment", headers=phh).json()
    mine = [n for n in bell if n["notification_type"] == "new_message"]
    assert len(mine) == 1 and "Awa Patiente" in mine[0]["title"] and "prête" not in str(mine)
