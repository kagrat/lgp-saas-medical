"""
Module Notifications internes (nouveau, ferme une lacune identifiee dans
l'audit du cahier des charges: les seuils d'alerte de stock existaient deja
comme donnee mais rien ne se declenchait reellement dessus).

Ce centre de notifications est le point d'extension pret pour brancher un
vrai fournisseur SMS plus tard (voir services/notifications.py, deja
documente comme "a completer") - sans avoir a tout reconstruire.
"""
import uuid

from fastapi import HTTPException, APIRouter, Depends
from typing import Optional

from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Notification, User, UserRole, NEW_STAFF_ROLES
from app.timeutils import utcnow
from app.schemas import NotificationOut
from app.deps import require_roles

router = APIRouter(prefix="/notifications", tags=["notifications"])


def create_stock_alert(db: Session, establishment_id: str, item_name: str, quantity: int, threshold: int) -> None:
    """
    Helper reutilisable, appele depuis pharmacy.py (confirmation de
    commande) et inventory.py (mise a jour de stock general) - le seul
    endroit qui decide QUAND creer une alerte de stock, pour eviter de
    dupliquer cette logique a plusieurs endroits.
    """
    notification = Notification(
        id=str(uuid.uuid4()), establishment_id=establishment_id, user_id=None,
        notification_type="stock_alert", title="Stock bas",
        message=f"{item_name}: il ne reste que {quantity} unité(s) (seuil d'alerte: {threshold}).",
    )
    db.add(notification)


def create_maintenance_alert(db: Session, establishment_id: str, equipment_name: str, due_date) -> None:
    """NOUVEAU (equipement general, gestion interne complete): meme
    principe que create_stock_alert, pour la maintenance preventive
    d'equipement echue ou a echeance."""
    notification = Notification(
        id=str(uuid.uuid4()), establishment_id=establishment_id, user_id=None,
        notification_type="maintenance_alert", title="Maintenance à prévoir",
        message=f"{equipment_name}: maintenance préventive prévue le {due_date.strftime('%d/%m/%Y')}.",
    )
    db.add(notification)


def create_appointment_notification(db: Session, doctor_user_id: str, establishment_id: str, patient_name: str, scheduled_at,
                                    patient_id: Optional[str] = None, appointment_id: Optional[str] = None) -> None:
    """
    NOUVEAU (demande explicite de M. Faustin: "un medecin est alerte pour
    un nouveau rendez-vous"). CIBLEE (user_id renseigne) - seul CE medecin
    doit la voir, pas tout l'etablissement.
    """
    notification = Notification(
        id=str(uuid.uuid4()), establishment_id=establishment_id, user_id=doctor_user_id,
        notification_type="new_appointment", title="Nouveau rendez-vous",
        message=f"{patient_name} - {scheduled_at.strftime('%d/%m/%Y a %H:%M')}",
        patient_id=patient_id, appointment_id=appointment_id,
    )
    db.add(notification)


def create_dossier_share_notification(db: Session, recipient_doctor_user_id: str, establishment_id: str, sender_doctor_name: str, patient_name: str,
                                      patient_id: Optional[str] = None) -> None:
    """
    NOUVEAU (demande explicite de M. Faustin: "si un confrere lui envoi un
    patient ou un dossier"). CIBLEE - seul le medecin destinataire du
    partage doit la voir.
    """
    notification = Notification(
        id=str(uuid.uuid4()), establishment_id=establishment_id, user_id=recipient_doctor_user_id,
        notification_type="dossier_share", title="Dossier partagé par un confrère",
        message=f"Dr {sender_doctor_name} t'a transmis le dossier de {patient_name}.",
        patient_id=patient_id,
    )
    db.add(notification)


def create_lab_request_notification(db: Session, lab_establishment_id: str, test_name: str, patient_name: str) -> None:
    """
    NOUVEAU (demande explicite de M. Faustin: "le laboratoire est alerte
    s'il y a une nouvelle analyse"). Diffusee a tout l'etablissement (pas
    cible a un technicien precis) - n'importe quel technicien de garde
    doit pouvoir la voir, meme principe que les alertes de stock pharmacie.
    """
    notification = Notification(
        id=str(uuid.uuid4()), establishment_id=lab_establishment_id, user_id=None,
        notification_type="new_lab_request", title="Nouvelle analyse demandée",
        message=f"{test_name} - {patient_name}",
    )
    db.add(notification)


def create_patient_notification(db: Session, patient_user_id: str, establishment_id: str, notification_type: str,
                                title: str, message: str, patient_id: Optional[str] = None,
                                appointment_id: Optional[str] = None) -> None:
    """
    NOUVEAU (retour de M. Faustin: "le patient doit avoir la cloche de
    notification"). CIBLEE sur le compte du patient (user_id renseigne): le
    personnel de l'etablissement ne la voit jamais (la liste du personnel
    filtre sur son etablissement ET sur user_id nul ou egal au sien).
    establishment_id = l'etablissement a l'origine de l'evenement (colonne
    obligatoire du modele), jamais utilise pour filtrer cote patient.
    """
    db.add(Notification(
        id=str(uuid.uuid4()), establishment_id=establishment_id, user_id=patient_user_id,
        notification_type=notification_type, title=title, message=message,
        patient_id=patient_id, appointment_id=appointment_id,
    ))


def notify_new_message(db: Session, *, establishment_id: str, recipient_user_id: Optional[str], title: str,
                       message: str, notification_type: str, patient_id: Optional[str] = None) -> None:
    """
    Alerte "nouveau message". Anti-spam: si une alerte du meme type, pour le
    meme destinataire et le meme expediteur, est deja NON LUE, on la met a
    jour au lieu d'en creer une nouvelle (10 messages d'affilee = 1 seule
    ligne dans la cloche). recipient_user_id=None = tout l'etablissement
    (guichet d'une pharmacie ou d'un laboratoire).
    """
    existing = (
        db.query(Notification)
        .filter(Notification.establishment_id == establishment_id, Notification.user_id == recipient_user_id,
                Notification.notification_type == notification_type, Notification.title == title,
                Notification.is_read == False)  # noqa: E712
        .first()
    )
    if existing:
        existing.message = message
        existing.created_at = utcnow()
        return
    db.add(Notification(
        id=str(uuid.uuid4()), establishment_id=establishment_id, user_id=recipient_user_id,
        notification_type=notification_type, title=title, message=message, patient_id=patient_id,
    ))


@router.get("/establishment", response_model=list[NotificationOut])
def list_notifications(unread_only: bool = False, db: Session = Depends(get_db),
                        current_user: User = Depends(require_roles(
                            UserRole.ESTABLISHMENT_ADMIN, UserRole.HR_MANAGER, UserRole.ACCOUNTANT, *NEW_STAFF_ROLES,
                            # CORRIGE (lacune identifiee lors d'un audit complet): le
                            # pharmacien ne pouvait jamais voir les alertes de stock bas
                            # generees sur SA PROPRE pharmacie - seul l'admin les voyait,
                            # alors que c'est le pharmacien qui doit reellement agir dessus.
                            UserRole.PHARMACIST,
                            # NOUVEAU (demande explicite de M. Faustin): medecin alerte
                            # pour un nouveau rendez-vous ou un dossier partage par un
                            # confrere; laboratoire alerte pour une nouvelle analyse.
                            UserRole.DOCTOR, UserRole.LAB_TECHNICIAN))):
    """
    Notifications de l'etablissement - diffusion generale (alertes de
    stock, maintenance, nouvelles analyses) VISIBLE PAR TOUS dans ces
    roles, PLUS les notifications personnellement ciblees a CE user precis
    (nouveau rendez-vous, dossier partage) - CORRIGE (lacune identifiee):
    avant, un filtrage par etablissement seul aurait permis a un medecin
    de voir les notifications personnelles d'un AUTRE medecin du meme
    etablissement.
    """
    query = db.query(Notification).filter(
        Notification.establishment_id == current_user.establishment_id,
        (Notification.user_id == None) | (Notification.user_id == current_user.id),
    )
    if unread_only:
        query = query.filter(Notification.is_read == False)
    notifications = query.order_by(Notification.created_at.desc()).limit(100).all()
    return notifications


@router.patch("/{notification_id}/read", response_model=NotificationOut)
def mark_read(notification_id: str, db: Session = Depends(get_db),
              current_user: User = Depends(require_roles(
                  UserRole.ESTABLISHMENT_ADMIN, UserRole.HR_MANAGER, UserRole.ACCOUNTANT, *NEW_STAFF_ROLES, UserRole.PHARMACIST,
                  UserRole.DOCTOR, UserRole.LAB_TECHNICIAN))):
    notification = db.query(Notification).filter(
        Notification.id == notification_id, Notification.establishment_id == current_user.establishment_id,
        (Notification.user_id == None) | (Notification.user_id == current_user.id),
    ).first()
    if not notification:
        # Avant: "return None" avec un response_model => erreur 500 au lieu d'un refus propre.
        raise HTTPException(status_code=404, detail="Notification introuvable")
    notification.is_read = True
    db.commit()
    db.refresh(notification)
    return notification


@router.post("/read-all", status_code=204)
def mark_all_read(db: Session = Depends(get_db),
                   current_user: User = Depends(require_roles(
                       UserRole.ESTABLISHMENT_ADMIN, UserRole.HR_MANAGER, UserRole.ACCOUNTANT, *NEW_STAFF_ROLES, UserRole.PHARMACIST,
                       UserRole.DOCTOR, UserRole.LAB_TECHNICIAN))):
    db.query(Notification).filter(
        Notification.establishment_id == current_user.establishment_id,
        (Notification.user_id == None) | (Notification.user_id == current_user.id),
        Notification.is_read == False,
    ).update({"is_read": True})
    db.commit()


# --- Cloche du PATIENT --------------------------------------------------------
# Strictement limitee aux notifications adressees a SON compte.

@router.get("/mine", response_model=list[NotificationOut])
def list_my_notifications(db: Session = Depends(get_db), current_user: User = Depends(require_roles(UserRole.PATIENT))):
    return (
        db.query(Notification).filter(Notification.user_id == current_user.id)
        .order_by(Notification.created_at.desc()).limit(50).all()
    )


@router.patch("/mine/{notification_id}/read", response_model=NotificationOut)
def mark_my_notification_read(notification_id: str, db: Session = Depends(get_db),
                              current_user: User = Depends(require_roles(UserRole.PATIENT))):
    try:
        uuid.UUID(notification_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="Notification introuvable")
    notification = db.query(Notification).filter(
        Notification.id == notification_id, Notification.user_id == current_user.id).first()
    if not notification:
        raise HTTPException(status_code=404, detail="Notification introuvable")
    notification.is_read = True
    db.commit()
    db.refresh(notification)
    return notification


@router.post("/mine/read-all", status_code=204)
def mark_all_my_notifications_read(db: Session = Depends(get_db),
                                   current_user: User = Depends(require_roles(UserRole.PATIENT))):
    db.query(Notification).filter(Notification.user_id == current_user.id, Notification.is_read == False  # noqa: E712
                                  ).update({"is_read": True})
    db.commit()
