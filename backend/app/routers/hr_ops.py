"""
Pointage du personnel et organigramme (cahier des charges complementaire).
- Pointage: chaque agent prend/termine son poste; RH/admin consultent.
- Organigramme: etablissement > services > chef de service > equipe.
"""
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_current_user, require_roles
from app.models import AttendanceRecord, Department, StaffProfile, User, UserRole, Establishment
from app.routers.scheduling import ALL_STAFF_ROLES, MANAGEMENT_ROLES
from app.timeutils import utcnow

router = APIRouter(prefix="/hr", tags=["rh"])

# Un pointage ouvert depuis plus de 20 h est considere oublie: il est cloture
# automatiquement a l'ouverture du suivant (evite des journees de 3 jours).
MAX_OPEN_HOURS = 20


class ClockIn(BaseModel):
    note: str | None = Field(default=None, max_length=300)


def _out(r: AttendanceRecord) -> dict:
    minutes = None
    if r.clock_out:
        minutes = int((r.clock_out - r.clock_in).total_seconds() // 60)
    return {
        "id": r.id, "user_id": r.user_id, "user_name": r.user.full_name if r.user else "",
        "role": getattr(r.user.role, "value", r.user.role) if r.user else "",
        "clock_in": r.clock_in.isoformat(), "clock_out": r.clock_out.isoformat() if r.clock_out else None,
        "minutes": minutes, "note": r.note,
    }


def _open_record(db: Session, user: User):
    return db.query(AttendanceRecord).filter(
        AttendanceRecord.user_id == user.id, AttendanceRecord.clock_out.is_(None)
    ).order_by(AttendanceRecord.clock_in.desc()).first()


@router.post("/attendance/clock-in", status_code=status.HTTP_201_CREATED)
def clock_in(payload: ClockIn, db: Session = Depends(get_db), current_user: User = Depends(require_roles(*ALL_STAFF_ROLES))):
    now = utcnow()
    open_rec = _open_record(db, current_user)
    if open_rec:
        if now - open_rec.clock_in < timedelta(hours=MAX_OPEN_HOURS):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Vous avez déjà pris votre poste")
        open_rec.clock_out = open_rec.clock_in + timedelta(hours=MAX_OPEN_HOURS)  # pointage oublie
        open_rec.note = ((open_rec.note or "") + " [clôturé automatiquement]").strip()
    rec = AttendanceRecord(establishment_id=current_user.establishment_id, user_id=current_user.id,
                           clock_in=now, note=payload.note)
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return _out(rec)


@router.post("/attendance/clock-out")
def clock_out(db: Session = Depends(get_db), current_user: User = Depends(require_roles(*ALL_STAFF_ROLES))):
    rec = _open_record(db, current_user)
    if not rec:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Aucun poste en cours")
    now = utcnow()
    rec.clock_out = min(now, rec.clock_in + timedelta(hours=MAX_OPEN_HOURS))
    db.commit()
    db.refresh(rec)
    return _out(rec)


@router.get("/attendance/mine")
def my_attendance(days: int = Query(default=31, ge=1, le=366), db: Session = Depends(get_db),
                  current_user: User = Depends(require_roles(*ALL_STAFF_ROLES))):
    since = utcnow() - timedelta(days=days)
    rows = db.query(AttendanceRecord).filter(
        AttendanceRecord.user_id == current_user.id, AttendanceRecord.clock_in >= since
    ).order_by(AttendanceRecord.clock_in.desc()).limit(500).all()
    open_rec = _open_record(db, current_user)
    return {"open": _out(open_rec) if open_rec else None, "records": [_out(r) for r in rows]}


@router.get("/attendance/establishment")
def establishment_attendance(start_date: str = None, end_date: str = None, db: Session = Depends(get_db),
                             current_user: User = Depends(require_roles(*MANAGEMENT_ROLES))):
    q = db.query(AttendanceRecord).filter(AttendanceRecord.establishment_id == current_user.establishment_id)
    try:
        if start_date:
            q = q.filter(AttendanceRecord.clock_in >= datetime.fromisoformat(start_date))
        if end_date:
            q = q.filter(AttendanceRecord.clock_in < datetime.fromisoformat(end_date) + timedelta(days=1))
    except ValueError:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Date invalide (AAAA-MM-JJ)")
    if not start_date and not end_date:
        q = q.filter(AttendanceRecord.clock_in >= utcnow() - timedelta(days=31))
    rows = q.order_by(AttendanceRecord.clock_in.desc()).limit(2000).all()
    present = [r for r in rows if r.clock_out is None and utcnow() - r.clock_in < timedelta(hours=MAX_OPEN_HOURS)]
    return {"records": [_out(r) for r in rows], "currently_present": [_out(r) for r in present]}


@router.get("/organigramme")
def organigramme(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Organigramme de l'etablissement: services, chef de service, membres, et
    personnel non affecte. Lecture ouverte a tout le personnel de l'etablissement."""
    if current_user.role == UserRole.PATIENT or not current_user.establishment_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Accès refusé")
    est = db.query(Establishment).filter(Establishment.id == current_user.establishment_id).first()
    depts = db.query(Department).filter(Department.establishment_id == current_user.establishment_id).order_by(Department.name).all()
    profiles = db.query(StaffProfile).join(User, StaffProfile.user_id == User.id).filter(
        User.establishment_id == current_user.establishment_id).all()
    by_dept: dict = {}
    for p in profiles:
        by_dept.setdefault(p.department_id, []).append(p)

    def member(p: StaffProfile):
        return {"user_id": p.user_id, "name": p.user.full_name, "role": getattr(p.user.role, "value", p.user.role),
                "position": p.position_title}

    services = []
    for d in depts:
        services.append({
            "id": d.id, "name": d.name,
            "head": {"user_id": d.head_user_id, "name": d.head_user.full_name} if d.head_user else None,
            "members": [member(p) for p in by_dept.get(d.id, []) if p.user_id != d.head_user_id],
        })
    assigned = {p.user_id for p in profiles if p.department_id}
    others = db.query(User).filter(
        User.establishment_id == current_user.establishment_id, User.role != UserRole.PATIENT,
        User.id.notin_(assigned) if assigned else User.id.isnot(None)).order_by(User.full_name).all()
    admin = [u for u in others if u.role == UserRole.ESTABLISHMENT_ADMIN]
    unassigned = [u for u in others if u.role != UserRole.ESTABLISHMENT_ADMIN]
    return {
        "establishment": est.name if est else "",
        "direction": [{"user_id": u.id, "name": u.full_name, "role": u.role.value} for u in admin],
        "services": services,
        "unassigned": [{"user_id": u.id, "name": u.full_name, "role": u.role.value} for u in unassigned],
    }
