"""
Rapport mensuel complet (cahier des charges, Module 6): synthese de l'activite
d'un etablissement sur un mois, en JSON (affichage + PDF cote navigateur) et en
Excel (.xlsx) cote serveur. Toutes les requetes sont bornees a l'etablissement
de l'utilisateur connecte.
"""
import io
from calendar import monthrange
from collections import defaultdict
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import require_roles
from app.models import (
    Admission, Appointment, AttendanceRecord, Doctor, Establishment, Invoice, LabTestRequest, LeaveRequest,
    Payment, PharmacyReservation, User, UserRole,
)
from app.timeutils import utcnow

router = APIRouter(prefix="/reports", tags=["rapports"])
REPORT_ROLES = (UserRole.ESTABLISHMENT_ADMIN, UserRole.ACCOUNTANT, UserRole.HR_MANAGER)


def _enum_val(v):
    return getattr(v, "value", v)


def build_monthly_report(db: Session, establishment_id: str, year: int, month: int) -> dict:
    start = datetime(year, month, 1)
    end = datetime(year + 1, 1, 1) if month == 12 else datetime(year, month + 1, 1)
    est = db.query(Establishment).filter(Establishment.id == establishment_id).first()

    appts = db.query(Appointment).filter(
        Appointment.establishment_id == establishment_id,
        Appointment.scheduled_at >= start, Appointment.scheduled_at < end).all()
    by_status: dict = defaultdict(int)
    per_doctor: dict = defaultdict(lambda: {"total": 0, "completed": 0})
    doctor_names = {d.id: d.user.full_name for d in db.query(Doctor).filter(Doctor.establishment_id == establishment_id).all()}
    for a in appts:
        by_status[_enum_val(a.status)] += 1
        row = per_doctor[doctor_names.get(a.doctor_id, "Inconnu")]
        row["total"] += 1
        if _enum_val(a.status) == "completed":
            row["completed"] += 1

    invoices = db.query(Invoice).filter(
        Invoice.establishment_id == establishment_id, Invoice.issued_at >= start, Invoice.issued_at < end,
        Invoice.status != "cancelled").all()
    invoiced = sum(i.total_amount for i in invoices)
    paid_on_those = sum(p.amount for i in invoices for p in i.payments)
    payments = db.query(Payment).join(Invoice, Payment.invoice_id == Invoice.id).filter(
        Invoice.establishment_id == establishment_id, Payment.paid_at >= start, Payment.paid_at < end).all()
    by_method: dict = defaultdict(float)
    for p in payments:
        by_method[p.payment_method] += p.amount

    reservations = db.query(PharmacyReservation).filter(
        PharmacyReservation.establishment_id == establishment_id,
        PharmacyReservation.created_at >= start, PharmacyReservation.created_at < end).all()
    res_by_status: dict = defaultdict(int)
    for r in reservations:
        res_by_status[_enum_val(r.status)] += 1

    tests = db.query(LabTestRequest).filter(
        LabTestRequest.establishment_id == establishment_id,
        LabTestRequest.created_at >= start, LabTestRequest.created_at < end).all()
    tests_by_status: dict = defaultdict(int)
    for t in tests:
        tests_by_status[_enum_val(t.status)] += 1

    admitted = db.query(Admission).filter(
        Admission.establishment_id == establishment_id,
        Admission.admission_date >= start, Admission.admission_date < end).count()
    discharged = db.query(Admission).filter(
        Admission.establishment_id == establishment_id,
        Admission.actual_discharge_date >= start, Admission.actual_discharge_date < end).count()

    att = db.query(AttendanceRecord).filter(
        AttendanceRecord.establishment_id == establishment_id,
        AttendanceRecord.clock_in >= start, AttendanceRecord.clock_in < end).all()
    hours: dict = defaultdict(float)
    for r in att:
        if r.clock_out:
            hours[r.user.full_name] += (r.clock_out - r.clock_in).total_seconds() / 3600
    leaves = db.query(LeaveRequest).filter(
        LeaveRequest.establishment_id == establishment_id, LeaveRequest.status == "approved",
        LeaveRequest.start_date < end.date(), LeaveRequest.end_date >= start.date()).count()

    return {
        "establishment": est.name if est else "",
        "period": {"year": year, "month": month, "label": f"{month:02d}/{year}", "days": monthrange(year, month)[1]},
        "generated_at": utcnow().isoformat(timespec="seconds"),
        "appointments": {
            "total": len(appts), "by_status": dict(by_status),
            "per_doctor": [{"doctor": k, **v} for k, v in sorted(per_doctor.items())],
            "distinct_patients": len({a.patient_id for a in appts}),
        },
        "billing": {
            "invoices_count": len(invoices), "invoiced": round(invoiced, 2),
            "collected_on_month_invoices": round(paid_on_those, 2),
            "outstanding": round(invoiced - paid_on_those, 2),
            "collected_in_month": round(sum(p.amount for p in payments), 2),
            "by_payment_method": {k: round(v, 2) for k, v in by_method.items()},
        },
        "pharmacy": {"reservations_total": len(reservations), "by_status": dict(res_by_status)},
        "laboratory": {"tests_total": len(tests), "by_status": dict(tests_by_status)},
        "hospitalizations": {"admitted": admitted, "discharged": discharged},
        "staff": {
            "hours_worked": [{"name": k, "hours": round(v, 1)} for k, v in sorted(hours.items())],
            "attendance_records": len(att), "approved_leaves_overlapping": leaves,
        },
    }


def _validate_period(year: int, month: int):
    if not (2000 <= year <= 2100 and 1 <= month <= 12):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Période invalide")


@router.get("/monthly")
def monthly_report(year: int = Query(default=None), month: int = Query(default=None), db: Session = Depends(get_db),
                   current_user: User = Depends(require_roles(*REPORT_ROLES))):
    now = utcnow()
    year, month = year or now.year, month or now.month
    _validate_period(year, month)
    return build_monthly_report(db, current_user.establishment_id, year, month)


@router.get("/monthly.xlsx")
def monthly_report_xlsx(year: int = Query(default=None), month: int = Query(default=None), db: Session = Depends(get_db),
                        current_user: User = Depends(require_roles(*REPORT_ROLES))):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment

    now = utcnow()
    year, month = year or now.year, month or now.month
    _validate_period(year, month)
    r = build_monthly_report(db, current_user.establishment_id, year, month)

    wb = Workbook()
    head_font, head_fill = Font(bold=True, color="FFFFFF"), PatternFill("solid", fgColor="1F6F5C")

    def sheet(title, header, rows, first=False):
        ws = wb.active if first else wb.create_sheet()
        ws.title = title[:31]
        ws.append(header)
        for c in ws[1]:
            c.font, c.fill, c.alignment = head_font, head_fill, Alignment(horizontal="center")
        for row in rows:
            ws.append([_safe_cell(v) for v in row])
        for col in ws.columns:
            ws.column_dimensions[col[0].column_letter].width = min(48, max(14, max(len(str(c.value or "")) for c in col) + 2))
        return ws

    a, b = r["appointments"], r["billing"]
    summary = [
        ("Établissement", r["establishment"]), ("Période", r["period"]["label"]),
        ("Rendez-vous (total)", a["total"]), ("Patients distincts", a["distinct_patients"]),
        ("Factures émises", b["invoices_count"]), ("Facturé (FCFA)", b["invoiced"]),
        ("Encaissé dans le mois (FCFA)", b["collected_in_month"]), ("Reste à encaisser sur les factures du mois (FCFA)", b["outstanding"]),
        ("Réservations pharmacie", r["pharmacy"]["reservations_total"]), ("Analyses de laboratoire", r["laboratory"]["tests_total"]),
        ("Hospitalisations (entrées)", r["hospitalizations"]["admitted"]), ("Hospitalisations (sorties)", r["hospitalizations"]["discharged"]),
        ("Congés approuvés sur la période", r["staff"]["approved_leaves_overlapping"]),
    ]
    sheet("Synthèse", ["Indicateur", "Valeur"], summary, first=True)
    sheet("Rendez-vous", ["Médecin", "Total", "Terminés"], [(d["doctor"], d["total"], d["completed"]) for d in a["per_doctor"]])
    sheet("Statuts RDV", ["Statut", "Nombre"], list(a["by_status"].items()))
    sheet("Encaissements", ["Mode de paiement", "Montant (FCFA)"], list(b["by_payment_method"].items()))
    sheet("Pharmacie", ["Statut", "Nombre"], list(r["pharmacy"]["by_status"].items()))
    sheet("Laboratoire", ["Statut", "Nombre"], list(r["laboratory"]["by_status"].items()))
    sheet("Pointage", ["Agent", "Heures travaillées"], [(h["name"], h["hours"]) for h in r["staff"]["hours_worked"]])

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(
        buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename=rapport-{year}-{month:02d}.xlsx"})


def _safe_cell(v):
    """Neutralise l'injection de formules Excel (=, +, -, @) dans les textes saisis par des utilisateurs."""
    if isinstance(v, str) and v[:1] in ("=", "+", "-", "@"):
        return "'" + v
    return v


# --- Declenchement manuel / externe des rappels RDV -------------------------
from fastapi import Header  # noqa: E402
from app.config import get_settings  # noqa: E402
from app.deps import get_current_user  # noqa: E402
import hmac  # noqa: E402
from app.ratelimit import rate_limit  # noqa: E402

reminders_router = APIRouter(prefix="/reminders", tags=["rappels"])


@reminders_router.post("/run", dependencies=[Depends(rate_limit("cron", 30, 300))])
def run_reminders(x_cron_token: str = Header(default=""), db: Session = Depends(get_db)):
    """Lance un passage des rappels 24 h. Reserve a un planificateur externe
    muni du jeton CRON_TOKEN (comparaison en temps constant). Sans CRON_TOKEN
    configure, l'endpoint est ferme."""
    from app.services.reminders import send_due_reminders
    token = get_settings().cron_token
    if not token or not hmac.compare_digest(x_cron_token.encode(), token.encode()):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès refusé")
    return send_due_reminders(db)
