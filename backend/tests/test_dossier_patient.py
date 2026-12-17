"""
Dossier patient reorganise (retour de M. Faustin): chaque information a une seule maison,
liste legere et paginee, isolation stricte entre patients.
"""
import datetime

from app.models import (
    AppointmentStatus, ClinicalFlag, ClinicalFlagType, DocumentType, MedicalDocument,
    PrescriptionItem, PrescriptionLabItem,
)
from app.timeutils import utcnow
from tests.helpers import uid


def _doc(world, clinic, doctor, patient, appt, kind, title, content="contenu secret", when=None):
    d = MedicalDocument(id=uid(), appointment_id=appt.id if appt else None, patient_id=patient.id, doctor_id=doctor.id,
                        establishment_id=clinic.id, document_type=kind, title=title, content=content,
                        created_at=when or utcnow())
    world.db.add(d)
    world.db.commit()
    return d


def _setup(world):
    clinic = world.establishment("Clinique Sainte-Marie")
    _, doctor, dh = world.doctor(clinic, "Dr Koffi")
    _, patient, ph = world.patient("Patient Dossier")
    appt = world.appointment(clinic, doctor, patient, when=utcnow() - datetime.timedelta(days=3),
                             status=AppointmentStatus.COMPLETED)
    return clinic, doctor, dh, patient, ph, appt


def test_vue_d_ensemble_compteurs_et_allergies(client, world):
    clinic, doctor, dh, patient, ph, appt = _setup(world)
    _doc(world, clinic, doctor, patient, appt, DocumentType.CONSULTATION_NOTE, "Note")
    _doc(world, clinic, doctor, patient, appt, DocumentType.PRESCRIPTION, "Ordonnance")
    _doc(world, clinic, doctor, patient, appt, DocumentType.CERTIFICATE, "Certificat")
    world.db.add(ClinicalFlag(id=uid(), patient_id=patient.id, flag_type=ClinicalFlagType.ALLERGY,
                              label="Penicilline", created_by_user_id=doctor.user_id))
    world.db.commit()
    r = client.get("/health-records/mine/overview", headers=ph)
    assert r.status_code == 200, r.text
    o = r.json()
    assert o["dossier_number"] == patient.dossier_number
    assert [f["label"] for f in o["clinical_flags"]] == ["Penicilline"]
    assert (o["consultations_count"], o["prescriptions_count"], o["documents_count"]) == (1, 1, 1)


def test_consultation_renvoie_vers_l_ordonnance_sans_la_recopier(client, world):
    clinic, doctor, dh, patient, ph, appt = _setup(world)
    note = _doc(world, clinic, doctor, patient, appt, DocumentType.CONSULTATION_NOTE, "Note du 12")
    presc = _doc(world, clinic, doctor, patient, appt, DocumentType.PRESCRIPTION, "Ordonnance", content="TRES SECRET")
    world.db.add_all([PrescriptionItem(id=uid(), document_id=presc.id, medication_name="Paracetamol", quantity=1),
                      PrescriptionItem(id=uid(), document_id=presc.id, medication_name="Amoxicilline", quantity=1),
                      PrescriptionLabItem(id=uid(), document_id=presc.id, test_name="NFS")])
    world.db.commit()
    page = client.get("/health-records/mine/consultations", headers=ph).json()
    assert page["total"] == 1
    c = page["items"][0]
    assert c["doctor_name"] == "Dr Koffi" and c["establishment_name"] == "Clinique Sainte-Marie"
    assert c["dossier_number"] == patient.dossier_number
    assert [n["id"] for n in c["notes"]] == [note.id]
    assert c["prescription_ids"] == [presc.id] and c["medication_count"] == 2 and c["lab_item_count"] == 1
    # liste legere: aucun contenu, y compris pour la note
    assert "TRES SECRET" not in str(page) and "contenu secret" not in str(page) and "content" not in c["notes"][0]


def test_aucun_document_n_apparait_deux_fois(client, world):
    clinic, doctor, dh, patient, ph, appt = _setup(world)
    _doc(world, clinic, doctor, patient, appt, DocumentType.CONSULTATION_NOTE, "Note")
    _doc(world, clinic, doctor, patient, appt, DocumentType.PRESCRIPTION, "Ordonnance")
    cert = _doc(world, clinic, doctor, patient, appt, DocumentType.CERTIFICATE, "Certificat")
    orphan = _doc(world, clinic, doctor, patient, None, DocumentType.CONSULTATION_NOTE, "Note sans rdv")
    docs = client.get("/health-records/mine/documents", headers=ph).json()
    assert {d["id"] for d in docs["items"]} == {cert.id, orphan.id}  # ni ordonnance, ni note rattachee
    assert docs["total"] == 2


def test_filtre_par_groupe_et_recherche(client, world):
    clinic, doctor, dh, patient, ph, appt = _setup(world)
    _doc(world, clinic, doctor, patient, appt, DocumentType.CERTIFICATE, "Certificat arret travail")
    _doc(world, clinic, doctor, patient, appt, DocumentType.DISCHARGE_SUMMARY, "Compte rendu de sortie")
    _doc(world, clinic, doctor, patient, appt, DocumentType.OTHER, "100% fiable_ok")
    g = client.get("/health-records/mine/documents", params={"group": "hospitalization"}, headers=ph).json()
    assert [d["title"] for d in g["items"]] == ["Compte rendu de sortie"]
    s = client.get("/health-records/mine/documents", params={"q": "arret"}, headers=ph).json()
    assert [d["title"] for d in s["items"]] == ["Certificat arret travail"]
    # les caracteres joker ne sont pas interpretes
    assert client.get("/health-records/mine/documents", params={"q": "%"}, headers=ph).json()["total"] == 1
    assert client.get("/health-records/mine/documents", params={"q": "_"}, headers=ph).json()["total"] == 1
    assert client.get("/health-records/mine/documents", params={"group": "nimporte"}, headers=ph).status_code == 422


def test_pagination_bornes_et_ordre_stable(client, world):
    clinic, doctor, dh, patient, ph, appt = _setup(world)
    for i in range(5):
        _doc(world, clinic, doctor, patient, appt, DocumentType.CERTIFICATE, f"Cert {i}",
             when=utcnow() - datetime.timedelta(hours=i))
    p1 = client.get("/health-records/mine/documents", params={"limit": 2}, headers=ph).json()
    p2 = client.get("/health-records/mine/documents", params={"limit": 2, "offset": 2}, headers=ph).json()
    assert p1["total"] == 5 and [d["title"] for d in p1["items"]] == ["Cert 0", "Cert 1"]
    assert [d["title"] for d in p2["items"]] == ["Cert 2", "Cert 3"]
    for bad in ({"limit": 0}, {"limit": 51}, {"offset": -1}):
        assert client.get("/health-records/mine/documents", params=bad, headers=ph).status_code == 422
    assert client.get("/health-records/mine", params={"limit": 201}, headers=ph).status_code == 422
    assert client.get("/health-records/mine", params={"limit": 1}, headers=ph).status_code == 200


def test_mine_filtre_par_type_et_reste_compatible(client, world):
    clinic, doctor, dh, patient, ph, appt = _setup(world)
    _doc(world, clinic, doctor, patient, appt, DocumentType.PRESCRIPTION, "Ordonnance")
    _doc(world, clinic, doctor, patient, appt, DocumentType.CERTIFICATE, "Certificat")
    assert len(client.get("/health-records/mine", headers=ph).json()) == 2
    only = client.get("/health-records/mine", params={"document_type": "prescription"}, headers=ph).json()
    assert [d["title"] for d in only] == ["Ordonnance"] and only[0]["dossier_number"] == patient.dossier_number


def test_un_patient_ne_voit_jamais_le_dossier_d_un_autre(client, world):
    clinic, doctor, dh, patient, ph, appt = _setup(world)
    secret = _doc(world, clinic, doctor, patient, appt, DocumentType.CERTIFICATE, "Certificat prive")
    _, other, oh = world.patient("Autre patient")
    for url in ("/health-records/mine", "/health-records/mine/documents", "/health-records/mine/consultations"):
        body = client.get(url, headers=oh).json()
        assert "Certificat prive" not in str(body)
    assert client.get(f"/health-records/mine/documents/{secret.id}", headers=oh).status_code == 404
    assert client.get(f"/health-records/mine/documents/{secret.id}", headers=ph).status_code == 200
    ov = client.get("/health-records/mine/overview", headers=oh).json()
    assert ov["dossier_number"] == other.dossier_number and ov["documents_count"] == 0 and ov["clinical_flags"] == []


def test_acces_refuse_aux_non_patients_et_aux_anonymes(client, world):
    clinic, doctor, dh, patient, ph, appt = _setup(world)
    for url in ("/health-records/mine/overview", "/health-records/mine/consultations",
                "/health-records/mine/documents", f"/health-records/mine/documents/{uid()}"):
        assert client.get(url).status_code in (401, 403)
        assert client.get(url, headers=dh).status_code == 403


def test_identifiant_invalide_donne_404_et_non_500(client, world):
    clinic, doctor, dh, patient, ph, appt = _setup(world)
    for bad in ("pas-un-uuid", "1", "' OR 1=1 --", uid()):
        assert client.get(f"/health-records/mine/documents/{bad}", headers=ph).status_code == 404


def test_document_complet_contient_le_contenu_a_l_ouverture(client, world):
    clinic, doctor, dh, patient, ph, appt = _setup(world)
    presc = _doc(world, clinic, doctor, patient, appt, DocumentType.PRESCRIPTION, "Ordonnance", content="Prendre 2/jour")
    world.db.add(PrescriptionItem(id=uid(), document_id=presc.id, medication_name="Paracetamol", quantity=1))
    world.db.commit()
    d = client.get(f"/health-records/mine/documents/{presc.id}", headers=ph).json()
    assert d["content"] == "Prendre 2/jour" and d["prescription_items"][0]["medication_name"] == "Paracetamol"
    assert d["dossier_number"] == patient.dossier_number


def test_patient_sans_dossier_obtient_des_reponses_vides(client, world):
    from app.models import UserRole
    u = world.user(UserRole.PATIENT, None, "Sans dossier")
    from tests.helpers import bearer
    h = bearer(u)
    assert client.get("/health-records/mine", headers=h).json() == []
    assert client.get("/health-records/mine/consultations", headers=h).json()["total"] == 0
    assert client.get("/health-records/mine/documents", headers=h).json()["total"] == 0
    assert client.get("/health-records/mine/overview", headers=h).json()["consultations_count"] == 0


def test_nombre_de_requetes_constant_quel_que_soit_le_volume(client, world):
    """Garde anti N+1: 30 consultations ne doivent pas multiplier les requetes SQL."""
    from sqlalchemy import event
    from tests.conftest import engine
    clinic, doctor, dh, patient, ph, appt = _setup(world)
    def count(url):
        n = {"q": 0}
        def inc(*a, **k): n["q"] += 1
        event.listen(engine, "before_cursor_execute", inc)
        try:
            assert client.get(url, headers=ph).status_code == 200
        finally:
            event.remove(engine, "before_cursor_execute", inc)
        return n["q"]
    _doc(world, clinic, doctor, patient, appt, DocumentType.CONSULTATION_NOTE, "n0")
    _doc(world, clinic, doctor, patient, appt, DocumentType.CERTIFICATE, "c0")
    base_c, base_d = count("/health-records/mine/consultations?limit=50"), count("/health-records/mine/documents?limit=50")
    for i in range(1, 30):
        a = world.appointment(clinic, doctor, patient, when=utcnow() - datetime.timedelta(days=i + 5),
                              status=AppointmentStatus.COMPLETED)
        _doc(world, clinic, doctor, patient, a, DocumentType.CONSULTATION_NOTE, f"n{i}")
        _doc(world, clinic, doctor, patient, a, DocumentType.PRESCRIPTION, f"p{i}")
        _doc(world, clinic, doctor, patient, a, DocumentType.CERTIFICATE, f"c{i}")
    assert count("/health-records/mine/consultations?limit=50") <= base_c + 2
    assert count("/health-records/mine/documents?limit=50") <= base_d + 1
    assert count("/health-records/mine") <= 8
