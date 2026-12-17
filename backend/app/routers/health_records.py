"""
Module "Dossier de sante structure" (nouveau).

Principe de conception, en accord avec l'isolation multi-tenant deja en
place ailleurs dans le projet (section 3 du cahier des charges: "chaque
etablissement ne voit que ses propres donnees"):

- Chaque document est OBLIGATOIREMENT rattache a un rendez-vous reel
  (appointment_id). Ca garantit une tracabilite complete: on sait toujours
  quel medecin, dans quel etablissement, a produit quel document, et pour
  quelle consultation. Impossible de creer un document "dans le vide".
- Un membre du staff (medecin/admin) ne voit que les documents crees dans
  SON etablissement, meme pour un patient qui a consulte ailleurs aussi -
  exactement comme il ne voit pas les rendez-vous des autres etablissements.
- Le PATIENT, lui, voit son dossier COMPLET, tous etablissements confondus
  - c'est son dossier de sante personnel, l'equivalent d'une carte Vitale:
  lui seul a une vue d'ensemble transversale.
"""
import uuid
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, exists, func, or_
from sqlalchemy.orm import Session, defer, joinedload, selectinload

from app.database import get_db
from app.models import (
    MedicalDocument, Appointment, Patient, Doctor, User, UserRole, AuditLog, PrescriptionItem, PrescriptionLabItem,
    DocumentType, ClinicalFlag,
)
from app.schemas import (
    MedicalDocumentCreate, MedicalDocumentOut, PrescriptionItemOut, PrescriptionLabItemOut,
    DossierDocumentLight, DossierConsultationOut, DossierConsultationPage, DossierDocumentPage,
    DossierOverview, ClinicalFlagOut,
)
from app.deps import require_roles

router = APIRouter(prefix="/health-records", tags=["dossier-sante"])


def _to_document_out(doc: MedicalDocument) -> MedicalDocumentOut:
    author_name = "Inconnu"
    if doc.doctor:
        author_name = doc.doctor.user.full_name
    elif doc.author:
        author_name = doc.author.full_name
    return MedicalDocumentOut(
        id=doc.id,
        appointment_id=doc.appointment_id,
        admission_id=doc.admission_id,
        patient_id=doc.patient_id,
        dossier_number=doc.patient.dossier_number if doc.patient else None,
        doctor_name=author_name,
        establishment_name=doc.establishment.name if doc.establishment else "Inconnu",
        document_type=doc.document_type,
        title=doc.title,
        content=doc.content,
        created_at=doc.created_at,
        prescription_items=[
            PrescriptionItemOut(id=i.id, medication_name=i.medication_name, quantity=i.quantity, dosage_instructions=i.dosage_instructions)
            for i in doc.prescription_items
        ],
        prescription_lab_items=[
            PrescriptionLabItemOut(id=i.id, test_name=i.test_name, sample_type=i.sample_type)
            for i in doc.prescription_lab_items
        ],
    )


@router.post("", response_model=MedicalDocumentOut, status_code=status.HTTP_201_CREATED)
def create_document(payload: MedicalDocumentCreate, db: Session = Depends(get_db),
                     current_user: User = Depends(require_roles(UserRole.ESTABLISHMENT_ADMIN, UserRole.DOCTOR))):
    appointment = db.query(Appointment).filter(Appointment.id == payload.appointment_id).first()
    if not appointment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rendez-vous introuvable")
    if appointment.establishment_id != current_user.establishment_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès refusé à ce rendez-vous")

    # Un medecin ne peut documenter que ses propres consultations, pas
    # celles de ses collegues (l'admin etablissement, lui, le peut).
    if current_user.role == UserRole.DOCTOR:
        doctor = db.query(Doctor).filter(Doctor.user_id == current_user.id).first()
        if not doctor or appointment.doctor_id != doctor.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Tu ne peux documenter que tes propres consultations")

    document = MedicalDocument(
        id=str(uuid.uuid4()),
        appointment_id=appointment.id,
        patient_id=appointment.patient_id,
        doctor_id=appointment.doctor_id,
        establishment_id=appointment.establishment_id,
        document_type=payload.document_type,
        title=payload.title,
        content=payload.content,
    )
    db.add(document)
    db.flush()

    if payload.prescription_items:
        for item in payload.prescription_items:
            db.add(PrescriptionItem(
                id=str(uuid.uuid4()), document_id=document.id,
                medication_name=item.medication_name, quantity=item.quantity,
                dosage_instructions=item.dosage_instructions,
            ))

    if payload.prescription_lab_items:
        for item in payload.prescription_lab_items:
            db.add(PrescriptionLabItem(
                id=str(uuid.uuid4()), document_id=document.id,
                test_name=item.test_name, sample_type=item.sample_type,
            ))

    db.add(AuditLog(user_id=current_user.id, establishment_id=appointment.establishment_id,
                     action="create_medical_document", details=f"Document '{payload.title}' ajouté au dossier"))
    db.commit()
    db.refresh(document)
    return _to_document_out(document)


# --- Dossier du patient (lecture) ------------------------------------------
# Principe (retour de M. Faustin, aligne sur Mon espace sante / NHS App / ePA):
# chaque information a UNE seule maison. Les ordonnances vivent dans "Mes
# ordonnances", les analyses dans "Mes analyses"; "Mon dossier patient" est
# une vue d'ensemble qui renvoie vers elles sans recopier leur contenu.
# Toutes les routes ci-dessous sont reservees au patient et filtrees sur SON
# dossier uniquement (jamais un identifiant fourni par le client).

# Documents "autres": tout sauf les ordonnances (leur maison) et les notes de
# consultation rattachees a un rendez-vous (affichees dans la consultation).
_DOC_GROUPS = {
    "certificate": [DocumentType.CERTIFICATE],
    "result": [DocumentType.LAB_RESULT],
    "hospitalization": [DocumentType.DAILY_PROGRESS_NOTE, DocumentType.NURSING_NOTE, DocumentType.DISCHARGE_SUMMARY],
    "other": [DocumentType.OTHER],
}
_CONSULTATION_TYPES = [DocumentType.CONSULTATION_NOTE, DocumentType.PRESCRIPTION]


def _current_patient(db: Session, user: User) -> Optional[Patient]:
    return db.query(Patient).filter(Patient.user_id == user.id).first()


def _author_name(doc: MedicalDocument) -> str:
    if doc.doctor and doc.doctor.user:
        return doc.doctor.user.full_name
    if doc.author:
        return doc.author.full_name
    return "Inconnu"


def _to_light(doc: MedicalDocument, dossier_number: Optional[str]) -> DossierDocumentLight:
    return DossierDocumentLight(
        id=doc.id, appointment_id=doc.appointment_id, admission_id=doc.admission_id,
        dossier_number=dossier_number, doctor_name=_author_name(doc),
        establishment_name=doc.establishment.name if doc.establishment else "Inconnu",
        document_type=doc.document_type, title=doc.title, created_at=doc.created_at,
    )


def _other_documents_filter(patient_id: str):
    return and_(
        MedicalDocument.patient_id == patient_id,
        MedicalDocument.document_type != DocumentType.PRESCRIPTION,
        or_(MedicalDocument.document_type != DocumentType.CONSULTATION_NOTE,
            MedicalDocument.appointment_id.is_(None)),
    )


def _consultation_filter(patient_id: str):
    return exists().where(and_(
        MedicalDocument.appointment_id == Appointment.id,
        MedicalDocument.patient_id == patient_id,
        MedicalDocument.document_type.in_(_CONSULTATION_TYPES),
    ))


def _light_loader():
    return [
        defer(MedicalDocument.content),
        joinedload(MedicalDocument.doctor).joinedload(Doctor.user),
        joinedload(MedicalDocument.author),
        joinedload(MedicalDocument.establishment),
    ]


@router.get("/mine", response_model=list[MedicalDocumentOut])
def my_health_record(
    document_type: Optional[DocumentType] = None,
    limit: int = Query(200, ge=1, le=200),
    offset: int = Query(0, ge=0, le=100000),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.PATIENT)),
):
    """Documents complets du patient, tous etablissements confondus.
    Pagine (limit/offset) et filtrable par type; utilise par "Mes ordonnances"."""
    patient = _current_patient(db, current_user)
    if not patient:
        return []
    query = (
        db.query(MedicalDocument)
        .options(
            joinedload(MedicalDocument.doctor).joinedload(Doctor.user),
            joinedload(MedicalDocument.author),
            joinedload(MedicalDocument.establishment),
            joinedload(MedicalDocument.patient),
            selectinload(MedicalDocument.prescription_items),
            selectinload(MedicalDocument.prescription_lab_items),
        )
        .filter(MedicalDocument.patient_id == patient.id)
    )
    if document_type is not None:
        query = query.filter(MedicalDocument.document_type == document_type)
    documents = query.order_by(MedicalDocument.created_at.desc(), MedicalDocument.id).offset(offset).limit(limit).all()
    return [_to_document_out(d) for d in documents]


@router.get("/mine/overview", response_model=DossierOverview)
def my_dossier_overview(db: Session = Depends(get_db),
                        current_user: User = Depends(require_roles(UserRole.PATIENT))):
    """Resume leger: numero de dossier, allergies/antecedents, compteurs. Ne charge aucun contenu."""
    patient = _current_patient(db, current_user)
    if not patient:
        return DossierOverview()
    flags = (
        db.query(ClinicalFlag).filter(ClinicalFlag.patient_id == patient.id)
        .order_by(ClinicalFlag.created_at.desc()).limit(100).all()
    )
    consultations = db.query(func.count(Appointment.id)).filter(
        Appointment.patient_id == patient.id, _consultation_filter(patient.id)).scalar() or 0
    prescriptions = db.query(func.count(MedicalDocument.id)).filter(
        MedicalDocument.patient_id == patient.id,
        MedicalDocument.document_type == DocumentType.PRESCRIPTION).scalar() or 0
    documents = db.query(func.count(MedicalDocument.id)).filter(_other_documents_filter(patient.id)).scalar() or 0
    return DossierOverview(
        dossier_number=patient.dossier_number,
        clinical_flags=[ClinicalFlagOut(id=f.id, flag_type=f.flag_type.value if hasattr(f.flag_type, "value") else f.flag_type,
                                        label=f.label, created_at=f.created_at) for f in flags],
        consultations_count=consultations, prescriptions_count=prescriptions, documents_count=documents,
    )


@router.get("/mine/consultations", response_model=DossierConsultationPage)
def my_consultations(
    limit: int = Query(10, ge=1, le=50),
    offset: int = Query(0, ge=0, le=100000),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.PATIENT)),
):
    """Chronologie des consultations. Chaque consultation porte sa note et des LIENS vers ses
    ordonnances (identifiants + compteurs), jamais le contenu des ordonnances."""
    patient = _current_patient(db, current_user)
    if not patient:
        return DossierConsultationPage(total=0, limit=limit, offset=offset, items=[])
    base = db.query(Appointment).filter(Appointment.patient_id == patient.id, _consultation_filter(patient.id))
    total = base.with_entities(func.count(Appointment.id)).scalar() or 0
    appointments = (
        base.options(joinedload(Appointment.doctor).joinedload(Doctor.user), joinedload(Appointment.establishment))
        .order_by(Appointment.scheduled_at.desc(), Appointment.id).offset(offset).limit(limit).all()
    )
    ids = [a.id for a in appointments]
    docs = []
    if ids:
        docs = (
            db.query(MedicalDocument).options(*_light_loader())
            .filter(MedicalDocument.patient_id == patient.id, MedicalDocument.appointment_id.in_(ids),
                    MedicalDocument.document_type.in_(_CONSULTATION_TYPES))
            .order_by(MedicalDocument.created_at.desc(), MedicalDocument.id).all()
        )
    prescription_ids = [d.id for d in docs if d.document_type == DocumentType.PRESCRIPTION]
    med_counts, lab_counts = {}, {}
    if prescription_ids:
        med_counts = dict(db.query(PrescriptionItem.document_id, func.count(PrescriptionItem.id))
                          .filter(PrescriptionItem.document_id.in_(prescription_ids))
                          .group_by(PrescriptionItem.document_id).all())
        lab_counts = dict(db.query(PrescriptionLabItem.document_id, func.count(PrescriptionLabItem.id))
                          .filter(PrescriptionLabItem.document_id.in_(prescription_ids))
                          .group_by(PrescriptionLabItem.document_id).all())
    by_appointment: dict = {}
    for d in docs:
        by_appointment.setdefault(d.appointment_id, []).append(d)
    items = []
    for a in appointments:
        group = by_appointment.get(a.id, [])
        presc = [d for d in group if d.document_type == DocumentType.PRESCRIPTION]
        items.append(DossierConsultationOut(
            appointment_id=a.id, scheduled_at=a.scheduled_at, dossier_number=patient.dossier_number,
            doctor_name=a.doctor.user.full_name if a.doctor and a.doctor.user else "Inconnu",
            establishment_name=a.establishment.name if a.establishment else "Inconnu",
            notes=[_to_light(d, patient.dossier_number) for d in group if d.document_type == DocumentType.CONSULTATION_NOTE],
            prescription_ids=[d.id for d in presc],
            medication_count=sum(med_counts.get(d.id, 0) for d in presc),
            lab_item_count=sum(lab_counts.get(d.id, 0) for d in presc),
        ))
    return DossierConsultationPage(total=total, limit=limit, offset=offset, items=items)


@router.get("/mine/documents", response_model=DossierDocumentPage)
def my_other_documents(
    group: Optional[Literal["certificate", "result", "hospitalization", "other"]] = None,
    q: Optional[str] = Query(None, max_length=100),
    limit: int = Query(20, ge=1, le=50),
    offset: int = Query(0, ge=0, le=100000),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.PATIENT)),
):
    """Documents sans maison dediee (certificats, comptes rendus, hospitalisation...), sans leur contenu."""
    patient = _current_patient(db, current_user)
    if not patient:
        return DossierDocumentPage(total=0, limit=limit, offset=offset, items=[])
    flt = _other_documents_filter(patient.id)
    query = db.query(MedicalDocument).filter(flt)
    if group:
        query = query.filter(MedicalDocument.document_type.in_(_DOC_GROUPS[group]))
    if q and q.strip():
        escaped = q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        query = query.filter(MedicalDocument.title.ilike(f"%{escaped}%", escape="\\"))
    total = query.with_entities(func.count(MedicalDocument.id)).scalar() or 0
    docs = (
        query.options(*_light_loader())
        .order_by(MedicalDocument.created_at.desc(), MedicalDocument.id).offset(offset).limit(limit).all()
    )
    return DossierDocumentPage(total=total, limit=limit, offset=offset,
                               items=[_to_light(d, patient.dossier_number) for d in docs])


@router.get("/mine/documents/{document_id}", response_model=MedicalDocumentOut)
def my_document(document_id: str, db: Session = Depends(get_db),
                current_user: User = Depends(require_roles(UserRole.PATIENT))):
    """Un document complet (contenu inclus), charge seulement a l'ouverture. 404 s'il n'est pas a ce patient."""
    try:
        uuid.UUID(document_id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document introuvable")
    patient = _current_patient(db, current_user)
    doc = None
    if patient:
        doc = (
            db.query(MedicalDocument)
            .options(
                joinedload(MedicalDocument.doctor).joinedload(Doctor.user), joinedload(MedicalDocument.author),
                joinedload(MedicalDocument.establishment), joinedload(MedicalDocument.patient),
                selectinload(MedicalDocument.prescription_items), selectinload(MedicalDocument.prescription_lab_items),
            )
            .filter(MedicalDocument.id == document_id, MedicalDocument.patient_id == patient.id)
            .first()
        )
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document introuvable")
    return _to_document_out(doc)


@router.get("/appointment/{appointment_id}", response_model=list[MedicalDocumentOut])
def documents_for_appointment(appointment_id: str, db: Session = Depends(get_db),
                               current_user: User = Depends(require_roles(
                                   UserRole.ESTABLISHMENT_ADMIN, UserRole.SECRETARY, UserRole.DOCTOR))):
    """Documents lies a un rendez-vous precis - utilise dans l'onglet Rendez-vous cote etablissement."""
    appointment = db.query(Appointment).filter(Appointment.id == appointment_id).first()
    if not appointment or appointment.establishment_id != current_user.establishment_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rendez-vous introuvable")

    documents = (
        db.query(MedicalDocument)
        .filter(MedicalDocument.appointment_id == appointment_id)
        .order_by(MedicalDocument.created_at.desc())
        .all()
    )
    return [_to_document_out(d) for d in documents]
