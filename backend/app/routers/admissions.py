"""
Module Hospitalisation (nouveau, demande confirmee par M. Faustin).

Principe: une Admission est distincte du rendez-vous ponctuel (Appointment).
Le medecin decide l'admission et la sortie. L'infirmier(e) releve les
constantes au quotidien. Le medecin fait sa tournee (notes de suivi). Les
transferts entre departements/chambres sont tracés. Isolation multi-tenant
identique au reste du projet: chaque etablissement ne voit que ses propres
hospitalisations.
"""
import uuid
from datetime import datetime
from app.timeutils import utcnow

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    Admission, VitalSigns, AdmissionTransfer, MedicalDocument, DocumentType,
    Patient, Doctor, Department, Room, Bed, User, UserRole, AuditLog, MedicationAdministration,
)
from app.schemas import (
    AdmissionCreate, AdmissionOut, AdmissionSummaryOut, AdmissionTransferCreate,
    AdmissionTransferOut, AdmissionDischarge, VitalSignsCreate, VitalSignsOut, ProgressNoteCreate,
    MedicationAdministrationCreate, MedicationAdministrationOut,
)
from app.deps import require_roles
from app.routers.health_records import _to_document_out

router = APIRouter(prefix="/admissions", tags=["hospitalisation"])


def _current_doctor(db: Session, current_user: User) -> Doctor:
    doctor = db.query(Doctor).filter(Doctor.user_id == current_user.id).first()
    if not doctor:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Profil médecin introuvable")
    return doctor


# Lecture des hospitalisations: tout le personnel soignant + RH/admin.
NIL_UUID = "00000000-0000-0000-0000-000000000000"
READ_ROLES = (
    UserRole.ESTABLISHMENT_ADMIN, UserRole.DOCTOR, UserRole.NURSE, UserRole.HR_MANAGER,
    UserRole.DEPARTMENT_HEAD, UserRole.MIDWIFE, UserRole.ANESTHETIST, UserRole.PHYSIOTHERAPIST,
)
# Constantes (signes vitaux): infirmier, sage-femme, anesthesiste.
CARE_ROLES = (UserRole.NURSE, UserRole.MIDWIFE, UserRole.ANESTHETIST)
# Notes de soins: + kinesitherapeute (seances de reeducation).
CARE_NOTE_ROLES = (UserRole.NURSE, UserRole.MIDWIFE, UserRole.ANESTHETIST, UserRole.PHYSIOTHERAPIST)
CARE_NOTE_LABELS = {
    UserRole.MIDWIFE: "Sage-femme", UserRole.ANESTHETIST: "Anesthésie", UserRole.PHYSIOTHERAPIST: "Kiné",
}


def _head_department_ids(db: Session, user: User) -> list:
    return [d.id for d in db.query(Department).filter(
        Department.establishment_id == user.establishment_id, Department.head_user_id == user.id).all()]


def _get_admission_in_scope(db: Session, admission_id: str, current_user: User) -> Admission:
    admission = db.query(Admission).filter(Admission.id == admission_id).first()
    if not admission or admission.establishment_id != current_user.establishment_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Hospitalisation introuvable")
    # Le chef de service ne voit que les hospitalisations de SON service.
    if current_user.role == UserRole.DEPARTMENT_HEAD and admission.department_id not in _head_department_ids(db, current_user):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Hospitalisation introuvable")
    return admission


def _to_summary_out(admission: Admission) -> AdmissionSummaryOut:
    return AdmissionSummaryOut(
        id=admission.id, patient_id=admission.patient_id,
        patient_name=admission.patient.user.full_name, dossier_number=admission.patient.dossier_number,
        admitting_doctor_name=admission.admitting_doctor.user.full_name,
        department_name=admission.department.name if admission.department else None,
        room_name=admission.room.name if admission.room else None,
        bed_label=admission.bed.label if admission.bed else None,
        status=admission.status, admission_date=admission.admission_date,
        expected_discharge_date=admission.expected_discharge_date,
    )


def _to_full_out(db: Session, admission: Admission) -> AdmissionOut:
    documents = (
        db.query(MedicalDocument)
        .filter(MedicalDocument.admission_id == admission.id)
        .order_by(MedicalDocument.created_at.desc())
        .all()
    )
    # NOUVEAU (lacune identifiee lors d'un audit complet: aucun suivi
    # d'administration des medicaments n'existait pour un patient
    # hospitalise).
    medications = (
        db.query(MedicationAdministration)
        .filter(MedicationAdministration.admission_id == admission.id)
        .order_by(MedicationAdministration.administered_at.desc())
        .all()
    )
    return AdmissionOut(
        id=admission.id, patient_id=admission.patient_id,
        patient_name=admission.patient.user.full_name, dossier_number=admission.patient.dossier_number,
        admitting_doctor_name=admission.admitting_doctor.user.full_name,
        department_id=admission.department_id, department_name=admission.department.name if admission.department else None,
        room_id=admission.room_id, room_name=admission.room.name if admission.room else None,
        bed_id=admission.bed_id, bed_label=admission.bed.label if admission.bed else None,
        status=admission.status, diagnosis=admission.diagnosis,
        admission_date=admission.admission_date, expected_discharge_date=admission.expected_discharge_date,
        actual_discharge_date=admission.actual_discharge_date, discharge_summary=admission.discharge_summary,
        vital_signs=[
            VitalSignsOut(
                id=v.id, recorded_by_name=v.recorded_by.full_name if v.recorded_by else "Inconnu",
                recorded_at=v.recorded_at, weight_kg=v.weight_kg, temperature_celsius=v.temperature_celsius,
                blood_pressure=v.blood_pressure, pulse_bpm=v.pulse_bpm,
                respiratory_rate=v.respiratory_rate, notes=v.notes,
            ) for v in admission.vital_signs
        ],
        transfers=[
            AdmissionTransferOut(
                id=t.id, from_department_name=t.from_department.name if t.from_department else None,
                to_department_name=t.to_department.name if t.to_department else None,
                from_room_name=t.from_room.name if t.from_room else None,
                to_room_name=t.to_room.name if t.to_room else None,
                transferred_by_name=t.transferred_by.full_name if t.transferred_by else "Inconnu",
                note=t.note, created_at=t.created_at,
            ) for t in admission.transfers
        ],
        documents=[_to_document_out(d) for d in documents],
        medication_administrations=[
            MedicationAdministrationOut(
                id=m.id, medication_name=m.medication_name, dosage=m.dosage,
                administered_by_name=m.administered_by.full_name if m.administered_by else "Inconnu",
                administered_at=m.administered_at, status=m.status, notes=m.notes,
            ) for m in medications
        ],
    )


@router.post("", response_model=AdmissionOut, status_code=status.HTTP_201_CREATED)
def admit_patient(payload: AdmissionCreate, db: Session = Depends(get_db),
                   current_user: User = Depends(require_roles(
                       UserRole.DOCTOR, UserRole.ESTABLISHMENT_ADMIN, UserRole.NURSE))):
    """
    CORRIGE (demande explicite de M. Faustin: "l'hospitalisation doit
    etre disponible pour l'ETS, et pour le personnel qui aura des liens
    avec les Patients") - avant, seul le medecin pouvait admettre un
    patient, alors que l'admin d'etablissement et l'infirmier avaient
    deja acces en LECTURE aux hospitalisations (incoherence reelle).
    L'infirmier ET l'admin peuvent desormais aussi creer une admission -
    le medecin admettant n'est plus forcement l'auteur de la demande
    (voir resolution ci-dessous).
    """
    if current_user.role == UserRole.DOCTOR:
        doctor = _current_doctor(db, current_user)
        # Un medecin peut neanmoins admettre au nom d'un confrere si precise.
        if payload.admitting_doctor_id and payload.admitting_doctor_id != doctor.id:
            other_doctor = db.query(Doctor).filter(
                Doctor.id == payload.admitting_doctor_id, Doctor.establishment_id == current_user.establishment_id,
            ).first()
            if not other_doctor:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Médecin admettant introuvable dans ton établissement")
            doctor = other_doctor
    else:
        # Infirmier ou admin d'etablissement: doivent obligatoirement
        # preciser QUEL medecin admet cliniquement le patient.
        if not payload.admitting_doctor_id:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Précise le médecin qui admet ce patient")
        doctor = db.query(Doctor).filter(
            Doctor.id == payload.admitting_doctor_id, Doctor.establishment_id == current_user.establishment_id,
        ).first()
        if not doctor:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Médecin admettant introuvable dans ton établissement")

    patient = db.query(Patient).filter(Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient introuvable")

    if payload.department_id:
        dept = db.query(Department).filter(Department.id == payload.department_id, Department.establishment_id == current_user.establishment_id).first()
        if not dept:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Département introuvable")
    if payload.room_id:
        room = db.query(Room).filter(Room.id == payload.room_id, Room.establishment_id == current_user.establishment_id).first()
        if not room:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chambre introuvable")

    # CORRIGE (bug reel: cette verification bloquait toute la CHAMBRE des
    # qu'UN lit etait occupe, empechant de fait plusieurs patients dans
    # une chambre a plusieurs lits - alors que l'affichage (RoomOut)
    # calculait deja l'occupation lit par lit. Verifie maintenant le LIT
    # precis, et exige un lit pour toute chambre qui en a).
    if payload.bed_id:
        bed = db.query(Bed).filter(Bed.id == payload.bed_id, Bed.room_id == payload.room_id).first()
        if not bed:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lit introuvable dans cette chambre")
        occupied = db.query(Admission).filter(Admission.bed_id == payload.bed_id, Admission.status == "active").first()
        if occupied:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Ce lit est déjà occupé")
    elif payload.room_id:
        has_beds = db.query(Bed).filter(Bed.room_id == payload.room_id).first()
        if has_beds:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Cette chambre a des lits individuels: précise lequel choisir")

    admission = Admission(
        id=str(uuid.uuid4()), establishment_id=current_user.establishment_id,
        patient_id=payload.patient_id, admitting_doctor_id=doctor.id,
        department_id=payload.department_id, room_id=payload.room_id, bed_id=payload.bed_id,
        status="active", diagnosis=payload.diagnosis,
        admission_date=utcnow(), expected_discharge_date=payload.expected_discharge_date,
    )
    db.add(admission)
    db.add(AuditLog(user_id=current_user.id, establishment_id=current_user.establishment_id,
                     action="admit_patient", details=f"Admission de {patient.user.full_name}"))
    db.commit()
    db.refresh(admission)
    return _to_full_out(db, admission)


@router.get("/establishment", response_model=list[AdmissionSummaryOut])
def list_admissions(admission_status: str = "active", db: Session = Depends(get_db),
                     current_user: User = Depends(require_roles(
                         *READ_ROLES))):
    """Liste des hospitalisations de l'etablissement. Par defaut, seulement
    les actives - le meme principe que pour les rendez-vous du medecin
    (une fois sortie, une hospitalisation ne doit pas encombrer la liste
    courante par defaut)."""
    query = db.query(Admission).filter(Admission.establishment_id == current_user.establishment_id)
    if current_user.role == UserRole.DEPARTMENT_HEAD:
        query = query.filter(Admission.department_id.in_(_head_department_ids(db, current_user) or [NIL_UUID]))
    if admission_status in ("active", "discharged"):
        query = query.filter(Admission.status == admission_status)
    admissions = query.order_by(Admission.admission_date.desc()).all()
    return [_to_summary_out(a) for a in admissions]


@router.get("/{admission_id}", response_model=AdmissionOut)
def get_admission(admission_id: str, db: Session = Depends(get_db),
                   current_user: User = Depends(require_roles(
                       *READ_ROLES))):
    admission = _get_admission_in_scope(db, admission_id, current_user)
    return _to_full_out(db, admission)


@router.post("/{admission_id}/vitals", response_model=VitalSignsOut, status_code=status.HTTP_201_CREATED)
def record_vitals(admission_id: str, payload: VitalSignsCreate, db: Session = Depends(get_db),
                   current_user: User = Depends(require_roles(*CARE_ROLES))):
    admission = _get_admission_in_scope(db, admission_id, current_user)
    if admission.status != "active":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cette hospitalisation est terminée")

    vitals = VitalSigns(
        id=str(uuid.uuid4()), admission_id=admission.id, recorded_by_user_id=current_user.id,
        weight_kg=payload.weight_kg, temperature_celsius=payload.temperature_celsius, blood_pressure=payload.blood_pressure,
        pulse_bpm=payload.pulse_bpm, respiratory_rate=payload.respiratory_rate, notes=payload.notes,
    )
    db.add(vitals)
    db.commit()
    db.refresh(vitals)
    return VitalSignsOut(
        id=vitals.id, recorded_by_name=current_user.full_name, recorded_at=vitals.recorded_at,
        weight_kg=vitals.weight_kg, temperature_celsius=vitals.temperature_celsius, blood_pressure=vitals.blood_pressure,
        pulse_bpm=vitals.pulse_bpm, respiratory_rate=vitals.respiratory_rate, notes=vitals.notes,
    )


@router.post("/{admission_id}/progress-note", status_code=status.HTTP_201_CREATED)
def add_progress_note(admission_id: str, payload: ProgressNoteCreate, db: Session = Depends(get_db),
                       current_user: User = Depends(require_roles(UserRole.DOCTOR))):
    """Note de tournee medicale quotidienne - meme principe de tracabilite
    que les documents lies a un rendez-vous, mais rattachee a l'admission."""
    admission = _get_admission_in_scope(db, admission_id, current_user)
    doctor = _current_doctor(db, current_user)

    document = MedicalDocument(
        id=str(uuid.uuid4()), admission_id=admission.id, patient_id=admission.patient_id,
        doctor_id=doctor.id, author_user_id=current_user.id, establishment_id=current_user.establishment_id,
        document_type=DocumentType.DAILY_PROGRESS_NOTE, title=payload.title, content=payload.content,
    )
    db.add(document)
    db.commit()
    db.refresh(document)
    return _to_document_out(document)


@router.post("/{admission_id}/nursing-note", status_code=status.HTTP_201_CREATED)
def add_nursing_note(admission_id: str, payload: ProgressNoteCreate, db: Session = Depends(get_db),
                      current_user: User = Depends(require_roles(*CARE_NOTE_ROLES))):
    """
    NOUVEAU (lacune identifiee lors d'un audit complet: "NURSING_NOTE"
    existait deja comme type de document possible, mais AUCUN endpoint ne
    permettait a un infirmier d'en creer un reellement - seul le medecin
    pouvait ecrire une note pour un patient hospitalise. Dans un hopital
    reel, le dossier de soins infirmiers (surveillance, soins prodigues,
    observations entre les visites medicales) est un document distinct et
    obligatoire, tenu par l'infirmier lui-meme - pas une simple copie du
    dossier medical du medecin.
    """
    admission = _get_admission_in_scope(db, admission_id, current_user)

    title = payload.title
    label = CARE_NOTE_LABELS.get(current_user.role)
    if label and not title.startswith(f"[{label}]"):
        title = f"[{label}] {title}"[:200]

    document = MedicalDocument(
        id=str(uuid.uuid4()), admission_id=admission.id, patient_id=admission.patient_id,
        doctor_id=None, author_user_id=current_user.id, establishment_id=current_user.establishment_id,
        document_type=DocumentType.NURSING_NOTE, title=title, content=payload.content,
    )
    db.add(document)
    db.commit()
    db.refresh(document)
    return _to_document_out(document)


@router.post("/{admission_id}/medications", response_model=MedicationAdministrationOut, status_code=status.HTTP_201_CREATED)
def record_medication_administration(admission_id: str, payload: MedicationAdministrationCreate, db: Session = Depends(get_db),
                                      current_user: User = Depends(require_roles(UserRole.NURSE, UserRole.MIDWIFE, UserRole.ANESTHETIST))):
    """
    NOUVEAU (lacune identifiee lors d'un audit complet: aucun suivi
    d'administration des medicaments n'existait pour un patient
    hospitalise - pratique quasi universelle en milieu hospitalier reel
    (le "MAR", Medication Administration Record). L'infirmier trace ici
    CHAQUE medicament reellement donne, pas seulement ce qui a ete
    prescrit sur le papier - y compris une dose omise ou refusee
    (status="held"/"refused"), information cliniquement importante.
    """
    admission = _get_admission_in_scope(db, admission_id, current_user)

    administration = MedicationAdministration(
        id=str(uuid.uuid4()), admission_id=admission.id,
        medication_name=payload.medication_name, dosage=payload.dosage,
        administered_by_user_id=current_user.id, status=payload.status, notes=payload.notes,
    )
    db.add(administration)
    db.add(AuditLog(user_id=current_user.id, establishment_id=current_user.establishment_id,
                     action="record_medication_administration",
                     details=f"{payload.medication_name} - {payload.status} pour {admission.patient.user.full_name}"))
    db.commit()
    db.refresh(administration)
    return MedicationAdministrationOut(
        id=administration.id, medication_name=administration.medication_name, dosage=administration.dosage,
        administered_by_name=current_user.full_name, administered_at=administration.administered_at,
        status=administration.status, notes=administration.notes,
    )


@router.post("/{admission_id}/transfer", response_model=AdmissionOut)
def transfer_admission(admission_id: str, payload: AdmissionTransferCreate, db: Session = Depends(get_db),
                        current_user: User = Depends(require_roles(UserRole.DOCTOR))):
    admission = _get_admission_in_scope(db, admission_id, current_user)
    if admission.status != "active":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cette hospitalisation est terminée")

    if payload.to_room_id:
        room = db.query(Room).filter(Room.id == payload.to_room_id, Room.establishment_id == current_user.establishment_id).first()
        if not room:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chambre introuvable")
        occupied = db.query(Admission).filter(
            Admission.room_id == payload.to_room_id, Admission.status == "active", Admission.id != admission.id
        ).first()
        if occupied:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cette chambre est déjà occupée")

    transfer = AdmissionTransfer(
        id=str(uuid.uuid4()), admission_id=admission.id,
        from_department_id=admission.department_id, to_department_id=payload.to_department_id,
        from_room_id=admission.room_id, to_room_id=payload.to_room_id,
        transferred_by_user_id=current_user.id, note=payload.note,
    )
    db.add(transfer)

    admission.department_id = payload.to_department_id or admission.department_id
    admission.room_id = payload.to_room_id
    db.commit()
    db.refresh(admission)
    return _to_full_out(db, admission)


@router.post("/{admission_id}/discharge", response_model=AdmissionOut)
def discharge_admission(admission_id: str, payload: AdmissionDischarge, db: Session = Depends(get_db),
                         current_user: User = Depends(require_roles(UserRole.DOCTOR))):
    admission = _get_admission_in_scope(db, admission_id, current_user)
    if admission.status != "active":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cette hospitalisation est déjà terminée")

    admission.status = "discharged"
    admission.actual_discharge_date = utcnow()
    admission.discharge_summary = payload.discharge_summary

    # CORRIGE (lacune identifiee lors d'un audit complet): le compte-rendu
    # de sortie n'apparaissait JAMAIS dans le dossier de sante du patient -
    # stocke uniquement sur Admission.discharge_summary, invisible cote
    # patient. Cree desormais aussi un vrai MedicalDocument, qui remonte
    # automatiquement dans /health-records/mine comme tout le reste.
    if payload.discharge_summary:
        doctor = _current_doctor(db, current_user)
        db.add(MedicalDocument(
            id=str(uuid.uuid4()), admission_id=admission.id, patient_id=admission.patient_id,
            doctor_id=doctor.id, author_user_id=current_user.id, establishment_id=current_user.establishment_id,
            document_type=DocumentType.DISCHARGE_SUMMARY, title="Compte-rendu de sortie d'hospitalisation",
            content=payload.discharge_summary,
        ))

    # Libere la chambre automatiquement - coherent avec le calcul
    # d'occupation en temps reel de RoomOut (jamais de champ stocke a
    # desynchroniser).
    db.commit()
    db.refresh(admission)
    return _to_full_out(db, admission)
