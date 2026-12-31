"""
Cahier complementaire + engagements du cahier principal: nouveaux roles, pointage,
organigramme, rapport mensuel (JSON + Excel), rappels RDV 24 h, signalement de panne.
"""
import datetime
import io

import pytest

from app.models import (
    AppointmentStatus, Department, Equipment, Notification, StaffProfile, UserRole, Admission,
)
from app.services import reminders as reminders_mod
from app.timeutils import utcnow
from tests.helpers import bearer, uid

NEW_ROLES = ["department_head", "midwife", "anesthetist", "physiotherapist", "radiologist", "maintenance_agent"]


@pytest.fixture()
def hospital(world):
    clinic = world.establishment("Hôpital Test")
    admin = world.user(UserRole.ESTABLISHMENT_ADMIN, clinic, "Admin")
    return clinic, admin, bearer(admin)


# ------------------------------------------------------------------ roles
@pytest.mark.parametrize("role", NEW_ROLES)
def test_l_admin_peut_creer_chaque_nouveau_role(client, hospital, role):
    clinic, admin, ah = hospital
    r = client.post("/establishments/staff", headers=ah, json={
        "email": f"{role}@test.com", "full_name": f"Agent {role}", "password": "MotDePasse!2026x", "role": role})
    assert r.status_code == 201, r.text


def test_un_role_inconnu_reste_refuse(client, hospital):
    clinic, admin, ah = hospital
    r = client.post("/establishments/staff", headers=ah, json={
        "email": "x@test.com", "full_name": "X Y", "password": "MotDePasse!2026x", "role": "super_admin"})
    assert r.status_code == 422


@pytest.mark.parametrize("role", NEW_ROLES)
def test_les_nouveaux_roles_sont_du_personnel_pour_le_desktop(role):
    from app.routers.auth import STAFF_ROLES
    assert UserRole(role) in STAFF_ROLES


# ------------------------------------------------------------------ pointage
def test_pointage_arrivee_depart_et_double_arrivee(client, world, hospital):
    clinic, admin, ah = hospital
    nurse, nh = world.staff(UserRole.MIDWIFE, clinic, "Sage Femme")
    assert client.post("/hr/attendance/clock-out", headers=nh).status_code == 409
    r = client.post("/hr/attendance/clock-in", json={}, headers=nh)
    assert r.status_code == 201 and r.json()["clock_out"] is None
    assert client.post("/hr/attendance/clock-in", json={}, headers=nh).status_code == 409
    mine = client.get("/hr/attendance/mine", headers=nh).json()
    assert mine["open"] and len(mine["records"]) == 1
    # la RH/admin voit qui est present
    est = client.get("/hr/attendance/establishment", headers=ah).json()
    assert [p["user_name"] for p in est["currently_present"]] == ["Sage Femme"]
    out = client.post("/hr/attendance/clock-out", headers=nh)
    assert out.status_code == 200 and out.json()["clock_out"] and out.json()["minutes"] >= 0
    assert client.get("/hr/attendance/mine", headers=nh).json()["open"] is None


def test_pointage_oublie_est_cloture_automatiquement(client, world, hospital):
    clinic, admin, ah = hospital
    u, uh = world.staff(UserRole.NURSE, clinic, "Infirmier")
    from app.models import AttendanceRecord
    world.db.add(AttendanceRecord(id=uid(), establishment_id=clinic.id, user_id=u.id,
                                  clock_in=utcnow() - datetime.timedelta(days=3)))
    world.db.commit()
    assert client.post("/hr/attendance/clock-in", json={}, headers=uh).status_code == 201
    rows = client.get("/hr/attendance/mine", headers=uh).json()["records"]
    closed = [r for r in rows if r["clock_out"]]
    assert closed and closed[0]["minutes"] == 20 * 60


def test_pointage_cloisonne_par_etablissement_et_role(client, world, hospital):
    clinic, admin, ah = hospital
    other = world.establishment("Autre")
    ou, oh = world.staff(UserRole.NURSE, other, "Autre infirmier")
    client.post("/hr/attendance/clock-in", json={}, headers=oh)
    assert client.get("/hr/attendance/establishment", headers=ah).json()["records"] == []
    nurse, nh = world.staff(UserRole.NURSE, clinic)
    assert client.get("/hr/attendance/establishment", headers=nh).status_code == 403
    _, ph = world.patient()[0], world.patient()[2]
    assert client.post("/hr/attendance/clock-in", json={}, headers=ph).status_code == 403


# ------------------------------------------------------------------ organigramme
def test_organigramme_services_chef_et_non_affectes(client, world, hospital):
    clinic, admin, ah = hospital
    head, hh = world.staff(UserRole.DEPARTMENT_HEAD, clinic, "Chef Maternité")
    mw, mh = world.staff(UserRole.MIDWIFE, clinic, "Sage Une")
    free, fh = world.staff(UserRole.NURSE, clinic, "Sans service")
    dept = Department(id=uid(), establishment_id=clinic.id, name="Maternité", head_user_id=head.id)
    world.db.add(dept)
    world.db.add(StaffProfile(id=uid(), user_id=head.id, department_id=dept.id, position_title="Chef"))
    world.db.add(StaffProfile(id=uid(), user_id=mw.id, department_id=dept.id, position_title="Sage-femme"))
    world.db.commit()
    org = client.get("/hr/organigramme", headers=mh).json()
    assert org["establishment"] == "Hôpital Test"
    assert [u["name"] for u in org["direction"]] == ["Admin"]
    svc = org["services"][0]
    assert svc["name"] == "Maternité" and svc["head"]["name"] == "Chef Maternité"
    assert [m["name"] for m in svc["members"]] == ["Sage Une"]
    assert [u["name"] for u in org["unassigned"]] == ["Sans service"]
    assert client.get("/hr/organigramme", headers=world.patient()[2]).status_code == 403


# ------------------------------------------------------------------ chef de service
def test_le_chef_de_service_ne_voit_que_les_conges_de_son_service(client, world, hospital):
    clinic, admin, ah = hospital
    head, hh = world.staff(UserRole.DEPARTMENT_HEAD, clinic, "Chef")
    mine, mineh = world.staff(UserRole.NURSE, clinic, "Dans mon service")
    other, otherh = world.staff(UserRole.NURSE, clinic, "Ailleurs")
    dept = Department(id=uid(), establishment_id=clinic.id, name="Chirurgie", head_user_id=head.id)
    world.db.add(dept)
    world.db.add(StaffProfile(id=uid(), user_id=mine.id, department_id=dept.id))
    world.db.commit()
    start = (utcnow() + datetime.timedelta(days=10)).date().isoformat()
    end = (utcnow() + datetime.timedelta(days=12)).date().isoformat()
    for h in (mineh, otherh):
        assert client.post("/scheduling/leave-requests", json={"start_date": start, "end_date": end, "reason": "repos"}, headers=h).status_code == 201
    seen = client.get("/scheduling/leave-requests/establishment", headers=hh).json()
    assert [l["user_name"] for l in seen] == ["Dans mon service"]
    all_ = client.get("/scheduling/leave-requests/establishment", headers=ah).json()
    assert len(all_) == 2
    ok = client.patch(f"/scheduling/leave-requests/{seen[0]['id']}/review", json={"approve": True}, headers=hh)
    assert ok.status_code == 200 and ok.json()["status"] == "approved"
    other_id = [l["id"] for l in all_ if l["user_name"] == "Ailleurs"][0]
    assert client.patch(f"/scheduling/leave-requests/{other_id}/review", json={"approve": True}, headers=hh).status_code == 404


# ------------------------------------------------------------------ soins
def test_sage_femme_kine_anesthesiste_notes_de_soins_etiquetees(client, world, hospital):
    clinic, admin, ah = hospital
    du, doctor, dh = world.doctor(clinic, "Dr A")
    pu, patient, ph = world.patient("Patiente")
    adm = Admission(id=uid(), establishment_id=clinic.id, patient_id=patient.id, admitting_doctor_id=doctor.id, status="active")
    world.db.add(adm)
    world.db.commit()
    mw, mh = world.staff(UserRole.MIDWIFE, clinic)
    kine, kh = world.staff(UserRole.PHYSIOTHERAPIST, clinic)
    an, anh = world.staff(UserRole.ANESTHETIST, clinic)
    r = client.post(f"/admissions/{adm.id}/nursing-note", json={"title": "Surveillance travail", "content": "RAS"}, headers=mh)
    assert r.status_code == 201 and r.json()["title"].startswith("[Sage-femme]")
    assert client.post(f"/admissions/{adm.id}/nursing-note", json={"title": "Séance", "content": "Mobilisation"}, headers=kh).status_code == 201
    # la kine ne saisit pas de constantes ni de medicaments; l'anesthesiste oui
    vit = {"temperature_celsius": 37.0, "pulse_bpm": 70}
    assert client.post(f"/admissions/{adm.id}/vitals", json=vit, headers=kh).status_code == 403
    assert client.post(f"/admissions/{adm.id}/vitals", json=vit, headers=anh).status_code == 201
    assert client.get(f"/admissions/{adm.id}", headers=kh).status_code == 200


def test_le_chef_de_service_voit_seulement_les_admissions_de_son_service(client, world, hospital):
    clinic, admin, ah = hospital
    du, doctor, dh = world.doctor(clinic, "Dr A")
    head, hh = world.staff(UserRole.DEPARTMENT_HEAD, clinic, "Chef")
    d1 = Department(id=uid(), establishment_id=clinic.id, name="Pédiatrie", head_user_id=head.id)
    d2 = Department(id=uid(), establishment_id=clinic.id, name="Chirurgie")
    world.db.add_all([d1, d2])
    ids = []
    for d in (d1, d2):
        _, patient, _ = world.patient()
        a = Admission(id=uid(), establishment_id=clinic.id, patient_id=patient.id, admitting_doctor_id=doctor.id,
                      department_id=d.id, status="active")
        world.db.add(a)
        ids.append(a.id)
    world.db.commit()
    listed = client.get("/admissions/establishment", headers=hh).json()
    assert [a["id"] for a in listed] == [ids[0]]
    assert client.get(f"/admissions/{ids[1]}", headers=hh).status_code == 404


# ------------------------------------------------------------------ maintenance
def test_agent_de_maintenance_et_signalement_de_panne(client, world, hospital):
    clinic, admin, ah = hospital
    item = Equipment(id=uid(), establishment_id=clinic.id, name="Échographe", status="fonctionnel")
    world.db.add(item)
    world.db.commit()
    agent, agh = world.staff(UserRole.MAINTENANCE_AGENT, clinic)
    nurse, nh = world.staff(UserRole.NURSE, clinic, "Inf")
    r = client.post(f"/equipment/{item.id}/report-issue", json={"description": "Écran noir"}, headers=nh)
    assert r.status_code == 201
    notes = client.get("/notifications/establishment", headers=agh).json()
    assert any(n["title"] == "Panne signalée : Échographe" for n in notes)
    assert client.get("/equipment/mine", headers=agh).status_code == 200
    # l'agent change l'etat mais ne peut ni renommer ni supprimer
    body = {"name": "PIRATE", "status": "maintenance", "notes": "pièce commandée",
            "next_maintenance_date": (utcnow() + datetime.timedelta(days=30)).date().isoformat()}
    up = client.patch(f"/equipment/{item.id}", json=body, headers=agh)
    assert up.status_code == 200 and up.json()["name"] == "Échographe" and up.json()["status"] == "maintenance"
    assert client.delete(f"/equipment/{item.id}", headers=agh).status_code == 403
    assert client.post(f"/equipment/{item.id}/report-issue", json={"description": "x y z"}, headers=world.patient()[2]).status_code == 403


def test_radiologue_utilise_le_circuit_des_analyses(client, world, hospital):
    clinic, admin, ah = hospital
    rad, rh = world.staff(UserRole.RADIOLOGIST, clinic)
    assert client.get("/lab/tests/establishment", headers=rh).status_code == 200


# ------------------------------------------------------------------ rapport mensuel
def test_rapport_mensuel_json_et_excel(client, world, hospital):
    clinic, admin, ah = hospital
    du, doctor, dh = world.doctor(clinic, "Dr Rapport")
    pu, patient, ph = world.patient()
    now = utcnow()
    world.appointment(clinic, doctor, patient, when=now, status=AppointmentStatus.COMPLETED)
    world.appointment(clinic, doctor, patient, when=now, status=AppointmentStatus.CONFIRMED)
    rep = client.get(f"/reports/monthly?year={now.year}&month={now.month}", headers=ah)
    assert rep.status_code == 200, rep.text
    j = rep.json()
    assert j["appointments"]["total"] == 2 and j["appointments"]["by_status"]["completed"] == 1
    assert j["appointments"]["per_doctor"][0]["doctor"] == "Dr Rapport"
    assert j["appointments"]["distinct_patients"] == 1
    x = client.get(f"/reports/monthly.xlsx?year={now.year}&month={now.month}", headers=ah)
    assert x.status_code == 200 and "spreadsheetml" in x.headers["content-type"]
    from openpyxl import load_workbook
    wb = load_workbook(io.BytesIO(x.content))
    assert "Synthèse" in wb.sheetnames and wb["Synthèse"]["B4"].value == 2


def test_rapport_mensuel_reserve_et_valide(client, world, hospital):
    clinic, admin, ah = hospital
    nurse, nh = world.staff(UserRole.NURSE, clinic)
    assert client.get("/reports/monthly", headers=nh).status_code == 403
    assert client.get("/reports/monthly?year=1900&month=13", headers=ah).status_code == 422
    assert client.get("/reports/monthly", headers=ah).status_code == 200  # mois courant par defaut


def test_export_excel_neutralise_les_formules():
    from app.routers.reports import _safe_cell
    assert _safe_cell("=1+1") == "'=1+1" and _safe_cell("Dr A") == "Dr A" and _safe_cell(5) == 5


# ------------------------------------------------------------------ rappels 24 h
@pytest.fixture()
def sms_spy(monkeypatch):
    sent = {"sms": [], "mail": []}
    monkeypatch.setattr(reminders_mod, "send_sms", lambda to, msg: sent["sms"].append((to, msg)) or True)
    monkeypatch.setattr(reminders_mod, "send_confirmation_email", lambda to, s, b: sent["mail"].append((to, s, b)) or True)
    return sent


def _book(world, hours_ahead, status=AppointmentStatus.CONFIRMED, created_ago_hours=30):
    clinic = world.establishment("Clinique Rappel")
    du, doctor, dh = world.doctor(clinic, "Dr Rappel")
    pu, patient, ph = world.patient("Awa", phone="+22900000000")
    appt = world.appointment(clinic, doctor, patient, when=utcnow() + datetime.timedelta(hours=hours_ahead), status=status)
    appt.created_at = utcnow() - datetime.timedelta(hours=created_ago_hours)
    world.db.commit()
    return appt, pu, ph


def test_rappel_envoye_une_seule_fois_par_sms_email_et_cloche(client, world, sms_spy):
    appt, pu, ph = _book(world, 20)
    s1 = reminders_mod.send_due_reminders(world.db)
    assert s1["sent"] == 1 and s1["sms"] == 1 and s1["email"] == 1
    assert sms_spy["sms"][0][0] == "+22900000000" and "Dr Rappel" in sms_spy["sms"][0][1]
    s2 = reminders_mod.send_due_reminders(world.db)
    assert s2["candidates"] == 0 and len(sms_spy["sms"]) == 1  # aucun doublon
    bell = client.get("/notifications/mine", headers=ph).json()
    assert any(n["title"] == "Rappel de rendez-vous" for n in bell)


@pytest.mark.parametrize("hours,status,created", [
    (40, AppointmentStatus.CONFIRMED, 50),     # trop tot
    (-3, AppointmentStatus.CONFIRMED, 50),     # deja passe
    (20, AppointmentStatus.CANCELLED, 30),     # annule
    (20, AppointmentStatus.COMPLETED, 30),
    (20, AppointmentStatus.CONFIRMED, 0.5),    # pris il y a quelques minutes
])
def test_aucun_rappel_hors_conditions(world, sms_spy, hours, status, created):
    _book(world, hours, status, created)
    assert reminders_mod.send_due_reminders(world.db)["sent"] == 0 and not sms_spy["sms"]


def test_un_sms_en_echec_n_empeche_ni_cloche_ni_email(client, world, monkeypatch):
    appt, pu, ph = _book(world, 20)
    def boom(*a): raise RuntimeError("reseau")
    monkeypatch.setattr(reminders_mod, "send_sms", boom)
    mails = []
    monkeypatch.setattr(reminders_mod, "send_confirmation_email", lambda *a: mails.append(a) or True)
    s = reminders_mod.send_due_reminders(world.db)
    assert s["sent"] == 1 and s["errors"] == 1 and len(mails) == 1
    assert any(n["title"] == "Rappel de rendez-vous" for n in client.get("/notifications/mine", headers=ph).json())


def test_declenchement_externe_protege_par_jeton(client, monkeypatch):
    from app.config import get_settings
    assert client.post("/reminders/run").status_code == 403   # pas de jeton configure: ferme
    monkeypatch.setattr(get_settings(), "cron_token", "secret-cron-token-123")
    assert client.post("/reminders/run", headers={"X-Cron-Token": "mauvais"}).status_code == 403
    ok = client.post("/reminders/run", headers={"X-Cron-Token": "secret-cron-token-123"})
    assert ok.status_code == 200 and "sent" in ok.json()
