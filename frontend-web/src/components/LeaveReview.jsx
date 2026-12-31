import { useEffect, useState } from 'react'
import api, { getErrorMessage } from '../api/client'

/** Demandes de conge a valider (chef de service: uniquement celles de son service). */
export default function LeaveReview() {
  const [leaves, setLeaves] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(null)

  async function load() {
    try { setLeaves((await api.get('/scheduling/leave-requests/establishment', { params: { leave_status: 'pending' } })).data) }
    catch (err) { setError(getErrorMessage(err, 'Impossible de charger les demandes.')) }
  }
  useEffect(() => { load() }, [])

  async function review(id, approve) {
    setBusy(id); setError('')
    try { await api.patch(`/scheduling/leave-requests/${id}/review`, { approve }); await load() }
    catch (err) { setError(getErrorMessage(err, 'Action impossible.')) }
    finally { setBusy(null) }
  }

  return (
    <div>
      <h2 className="font-display text-xl font-semibold text-forest-900 mb-4">Congés à valider</h2>
      {error && <p role="alert" className="text-clay-600 mb-3 text-sm">{error}</p>}
      {leaves.length === 0 && !error && <p className="text-sm text-forest-700">Aucune demande en attente.</p>}
      <div className="space-y-2">
        {leaves.map((l) => (
          <div key={l.id} className="rounded-xl border border-forest-100 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-medium text-forest-900">{l.user_name}</p>
              <p className="text-sm text-forest-700">Du {new Date(l.start_date).toLocaleDateString('fr-FR')} au {new Date(l.end_date).toLocaleDateString('fr-FR')}{l.reason ? ` - ${l.reason}` : ''}</p>
            </div>
            <div className="flex gap-2">
              <button disabled={busy === l.id} onClick={() => review(l.id, true)} className="rounded-full bg-[var(--portal-accent)] text-white px-4 py-1.5 text-sm font-semibold disabled:opacity-50">Approuver</button>
              <button disabled={busy === l.id} onClick={() => review(l.id, false)} className="rounded-full border border-clay-500/40 text-clay-600 px-4 py-1.5 text-sm disabled:opacity-50">Refuser</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
