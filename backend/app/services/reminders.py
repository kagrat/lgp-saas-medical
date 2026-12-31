"""
Rappels automatiques de rendez-vous, 24 h avant (cahier des charges, Phase 2).

Principes de robustesse:
- ANTI-DOUBLON: chaque rendez-vous est "reclame" par un UPDATE atomique
  (reminder_sent_at IS NULL -> maintenant). Deux passages simultanes (deux
  instances, ou ordonnanceur + declenchement manuel) ne peuvent pas envoyer
  deux fois le meme rappel.
- ISOLATION DES ERREURS: un SMS/e-mail en echec n'empeche ni la cloche ni les
  autres rendez-vous; l'erreur est journalisee (sans numero ni contenu).
- Aucun envoi pour un RDV annule, termine, passe, ou pris il y a moins de 2 h.
"""
import logging
from datetime import timedelta

from sqlalchemy import update
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Appointment, AppointmentStatus
from app.services.notifications import send_confirmation_email, send_sms
from app.timeutils import utcnow

logger = logging.getLogger("lgp.reminders")


def _message(appt: Appointment) -> str:
    when = appt.scheduled_at.strftime("%d/%m/%Y à %H:%M")
    doctor = appt.doctor.user.full_name if appt.doctor and appt.doctor.user else "votre médecin"
    place = appt.establishment.name if appt.establishment else ""
    return f"Rappel SpeedSanté+ : rendez-vous le {when} avec {doctor}" + (f" ({place})." if place else ".")


def send_due_reminders(db: Session, now=None) -> dict:
    cfg = get_settings()
    now = now or utcnow()
    horizon = now + timedelta(hours=cfg.reminder_lead_hours)
    candidates = db.query(Appointment.id).filter(
        Appointment.status == AppointmentStatus.CONFIRMED,
        Appointment.reminder_sent_at.is_(None),
        Appointment.scheduled_at > now, Appointment.scheduled_at <= horizon,
        Appointment.created_at <= now - timedelta(hours=2),
    ).limit(500).all()

    stats = {"candidates": len(candidates), "sent": 0, "sms": 0, "email": 0, "errors": 0}
    from app.routers.notifications import create_patient_notification  # evite un import circulaire

    for (appt_id,) in candidates:
        claimed = db.execute(
            update(Appointment).where(Appointment.id == appt_id, Appointment.reminder_sent_at.is_(None))
            .values(reminder_sent_at=now)
        ).rowcount
        db.commit()
        if not claimed:
            continue
        appt = db.query(Appointment).filter(Appointment.id == appt_id).first()
        if not appt or not appt.patient or not appt.patient.user:
            continue
        user, text = appt.patient.user, _message(appt)
        try:
            create_patient_notification(db, user.id, appt.establishment_id, "appointment_reminder",
                                        "Rappel de rendez-vous", text, patient_id=appt.patient_id, appointment_id=appt.id)
            db.commit()
        except Exception:  # noqa: BLE001
            db.rollback()
            stats["errors"] += 1
            logger.exception("Rappel: notification interne impossible (rdv=%s)", appt_id)
        if user.phone:
            try:
                if send_sms(user.phone, text):
                    stats["sms"] += 1
            except Exception as exc:  # noqa: BLE001
                stats["errors"] += 1
                logger.warning("Rappel: SMS en echec (rdv=%s, %s)", appt_id, type(exc).__name__)
        if user.email:
            try:
                if send_confirmation_email(user.email, "Rappel de votre rendez-vous", text):
                    stats["email"] += 1
            except Exception as exc:  # noqa: BLE001
                stats["errors"] += 1
                logger.warning("Rappel: e-mail en echec (rdv=%s, %s)", appt_id, type(exc).__name__)
        stats["sent"] += 1
    if stats["candidates"]:
        logger.info("Rappels RDV: %s", stats)
    return stats
