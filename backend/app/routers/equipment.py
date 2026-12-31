"""
Module Equipement general (nouveau, gestion interne complete, demande M.
Faustin) - equipement medical HORS laboratoire (le laboratoire garde ses
propres routes dans lab_catalog.py, table partagee mais routes distinctes).
Ajoute le suivi de maintenance preventive, absent jusqu'ici.
"""
import uuid
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Equipment, Department, Notification, User, UserRole, AuditLog
from pydantic import BaseModel, Field
from app.schemas import GeneralEquipmentCreate, GeneralEquipmentOut
from app.timeutils import utcnow
from app.deps import require_roles
from app.routers.notifications import create_maintenance_alert

router = APIRouter(prefix="/equipment", tags=["equipement"])


def _to_out(item: Equipment) -> GeneralEquipmentOut:
    maintenance_due = bool(item.next_maintenance_date and item.next_maintenance_date <= date.today())
    return GeneralEquipmentOut(
        id=item.id, name=item.name, category=item.category,
        department_id=item.department_id, department_name=item.department.name if item.department else None,
        status=item.status, notes=item.notes,
        last_maintenance_date=item.last_maintenance_date, next_maintenance_date=item.next_maintenance_date,
        maintenance_due=maintenance_due,
    )


@router.post("", response_model=GeneralEquipmentOut, status_code=status.HTTP_201_CREATED)
def create_equipment(payload: GeneralEquipmentCreate, db: Session = Depends(get_db),
                      current_user: User = Depends(require_roles(UserRole.ESTABLISHMENT_ADMIN))):
    if payload.department_id:
        dept = db.query(Department).filter(
            Department.id == payload.department_id, Department.establishment_id == current_user.establishment_id
        ).first()
        if not dept:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Département introuvable")

    item = Equipment(
        id=str(uuid.uuid4()), establishment_id=current_user.establishment_id,
        department_id=payload.department_id, name=payload.name, category=payload.category,
        status=payload.status, notes=payload.notes,
        last_maintenance_date=payload.last_maintenance_date, next_maintenance_date=payload.next_maintenance_date,
    )
    db.add(item)

    if item.next_maintenance_date and item.next_maintenance_date <= date.today():
        create_maintenance_alert(db, current_user.establishment_id, item.name, item.next_maintenance_date)

    db.commit()
    db.refresh(item)
    return _to_out(item)


@router.get("/mine", response_model=list[GeneralEquipmentOut])
def list_equipment(db: Session = Depends(get_db),
                    current_user: User = Depends(require_roles(
                        UserRole.ESTABLISHMENT_ADMIN, UserRole.HR_MANAGER, UserRole.MAINTENANCE_AGENT))):
    items = db.query(Equipment).filter(Equipment.establishment_id == current_user.establishment_id).order_by(Equipment.name).all()
    return [_to_out(i) for i in items]


@router.patch("/{equipment_id}", response_model=GeneralEquipmentOut)
def update_equipment(equipment_id: str, payload: GeneralEquipmentCreate, db: Session = Depends(get_db),
                      current_user: User = Depends(require_roles(UserRole.ESTABLISHMENT_ADMIN, UserRole.MAINTENANCE_AGENT))):
    item = db.query(Equipment).filter(
        Equipment.id == equipment_id, Equipment.establishment_id == current_user.establishment_id
    ).first()
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Équipement introuvable")

    if payload.department_id:
        dept = db.query(Department).filter(
            Department.id == payload.department_id, Department.establishment_id == current_user.establishment_id
        ).first()
        if not dept:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Département introuvable")

    was_due = bool(item.next_maintenance_date and item.next_maintenance_date <= date.today())

    if current_user.role == UserRole.ESTABLISHMENT_ADMIN:
        # Seul l'admin modifie l'identite de l'equipement; l'agent de
        # maintenance ne touche qu'a l'etat, aux notes et aux dates.
        item.name = payload.name
        item.category = payload.category
        item.department_id = payload.department_id
    item.status = payload.status
    item.notes = payload.notes
    item.last_maintenance_date = payload.last_maintenance_date
    item.next_maintenance_date = payload.next_maintenance_date

    now_due = bool(item.next_maintenance_date and item.next_maintenance_date <= date.today())
    # NOUVEAU: meme logique de franchissement que les alertes de stock -
    # alerte uniquement au moment ou l'echeance passe due, pas a chaque
    # sauvegarde repetee.
    if now_due and not was_due:
        create_maintenance_alert(db, current_user.establishment_id, item.name, item.next_maintenance_date)

    db.commit()
    db.refresh(item)
    return _to_out(item)


class EquipmentIssueReport(BaseModel):
    description: str = Field(min_length=3, max_length=500)


REPORTER_ROLES = (
    UserRole.ESTABLISHMENT_ADMIN, UserRole.DOCTOR, UserRole.NURSE, UserRole.MIDWIFE, UserRole.ANESTHETIST,
    UserRole.PHYSIOTHERAPIST, UserRole.RADIOLOGIST, UserRole.LAB_TECHNICIAN, UserRole.DEPARTMENT_HEAD,
    UserRole.RECEPTIONIST, UserRole.SECRETARY, UserRole.PHARMACIST,
)


@router.post("/{equipment_id}/report-issue", status_code=status.HTTP_201_CREATED)
def report_issue(equipment_id: str, payload: EquipmentIssueReport, db: Session = Depends(get_db),
                 current_user: User = Depends(require_roles(*REPORTER_ROLES))):
    """Signalement d'une panne par le personnel: alerte visible dans la cloche
    de l'admin et des agents de maintenance de l'etablissement."""
    item = db.query(Equipment).filter(
        Equipment.id == equipment_id, Equipment.establishment_id == current_user.establishment_id
    ).first()
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Équipement introuvable")
    db.add(Notification(
        id=str(uuid.uuid4()), establishment_id=current_user.establishment_id, user_id=None,
        notification_type="equipment_issue", title=f"Panne signalée : {item.name}"[:200],
        message=f"{current_user.full_name} : {payload.description}"[:500],
    ))
    db.add(AuditLog(user_id=current_user.id, establishment_id=current_user.establishment_id,
                    action="report_equipment_issue", details=f"{item.name}: {payload.description}"[:300]))
    db.commit()
    return {"detail": "Signalement transmis à la maintenance"}


@router.get("/reportable", response_model=list[GeneralEquipmentOut])
def list_reportable_equipment(db: Session = Depends(get_db),
                              current_user: User = Depends(require_roles(*REPORTER_ROLES))):
    """Liste (lecture seule) pour choisir l'equipement a signaler."""
    items = db.query(Equipment).filter(Equipment.establishment_id == current_user.establishment_id).order_by(Equipment.name).all()
    return [_to_out(i) for i in items]


@router.delete("/{equipment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_equipment(equipment_id: str, db: Session = Depends(get_db),
                      current_user: User = Depends(require_roles(UserRole.ESTABLISHMENT_ADMIN))):
    item = db.query(Equipment).filter(
        Equipment.id == equipment_id, Equipment.establishment_id == current_user.establishment_id
    ).first()
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Équipement introuvable")
    db.delete(item)
    db.commit()
