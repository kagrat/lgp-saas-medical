import { useEffect, useState } from 'react'
import { Timer } from 'lucide-react'
import api, { getErrorMessage, getRole } from '../api/client'

// Roles pouvant pointer (miroir de ALL_STAFF_ROLES cote serveur).
const CLOCK_ROLES = new Set([
  'establishment_admin', 'doctor', 'secretary', 'pharmacist', 'lab_technician', 'nurse', 'receptionist', 'accountant',
  'hr_manager', 'department_head', 'midwife', 'anesthetist', 'physiotherapist', 'radiologist', 'maintenance_agent',
])

function fmt(iso) {
  // Le serveur renvoie de l'UTC sans fuseau: on force le "Z" pour afficher l'heure locale.
  return new Date(iso.endsWith('Z') ? iso : `${iso}Z`).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
}

/** Bouton "Prendre / Terminer mon poste" du menu lateral (pointage). */
export default function ClockWidget() {
  const [open, setOpen] = useState(null) // pointage en cours ou null
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const allowed = CLOCK_ROLES.has(getRole())

  useEffect(() => {
    if (!allowed) return
    api.get('/hr/attendance/mine', { params: { days: 2 } })
      .then(({ data }) => { setOpen(data.open); setReady(true) })
      .catch(() => {})
  }, [allowed])

  if (!allowed || !ready) return null

  async function toggle() {
    setBusy(true); setError('')
    try {
      if (open) { await api.post('/hr/attendance/clock-out'); setOpen(null) }
      else { const { data } = await api.post('/hr/attendance/clock-in', {}); setOpen(data) }
    } catch (err) { setError(getErrorMessage(err, 'Pointage impossible.')) }
    finally { setBusy(false) }
  }

  return (
    <div className="px-6 py-3 border-t border-white/10 text-xs text-white/80">
      <p className="flex items-center gap-2 mb-1.5"><Timer className="w-4 h-4" strokeWidth={1.75} />
        {open ? `Poste pris à ${fmt(open.clock_in)}` : 'Poste non commencé'}</p>
      <button onClick={toggle} disabled={busy}
        className="w-full rounded-full bg-white/15 hover:bg-white/25 text-white py-1.5 font-semibold disabled:opacity-50">
        {busy ? '…' : open ? 'Terminer mon poste' : 'Prendre mon poste'}
      </button>
      {error && <p role="alert" className="mt-1 text-amber-200">{error}</p>}
    </div>
  )
}
