import { useEffect, useState } from 'react'
import api, { getErrorMessage } from '../api/client'
import { ROLE_LABELS } from '../utils/roles'

const utc = (iso) => new Date(iso.endsWith('Z') ? iso : `${iso}Z`)
const dt = (iso) => utc(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const dur = (m) => (m == null ? 'en cours' : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`)

/** Pointage du personnel (vue RH / administration): presents maintenant + historique filtrable. */
export default function AttendanceManager() {
  const [data, setData] = useState({ records: [], currently_present: [] })
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [error, setError] = useState('')

  async function load() {
    setError('')
    try {
      const params = {}
      if (start) params.start_date = start
      if (end) params.end_date = end
      setData((await api.get('/hr/attendance/establishment', { params })).data)
    } catch (err) { setError(getErrorMessage(err, 'Impossible de charger le pointage.')) }
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <h2 className="font-display text-xl font-semibold text-forest-900 mb-4">Pointage du personnel</h2>
      {error && <p role="alert" className="text-clay-600 mb-3 text-sm">{error}</p>}
      <div className="rounded-xl border border-forest-100 bg-white p-4 mb-5">
        <p className="text-sm font-medium text-forest-900 mb-2">Présents en ce moment ({data.currently_present.length})</p>
        <div className="flex flex-wrap gap-2">
          {data.currently_present.length === 0 && <span className="text-sm text-forest-700">Personne n'a pris son poste.</span>}
          {data.currently_present.map((r) => (
            <span key={r.id} className="rounded-full bg-forest-50 border border-forest-100 px-3 py-1 text-sm text-forest-900">
              {r.user_name} <span className="text-xs text-forest-700">depuis {dt(r.clock_in)}</span>
            </span>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3 mb-3">
        <label className="text-xs text-forest-700">Du<input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="block rounded-lg border border-forest-100 px-2 py-1.5 text-sm" /></label>
        <label className="text-xs text-forest-700">Au<input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="block rounded-lg border border-forest-100 px-2 py-1.5 text-sm" /></label>
        <button onClick={load} className="rounded-full bg-[var(--portal-accent)] text-white px-4 py-1.5 text-sm font-semibold">Filtrer</button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-forest-100 bg-white">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-forest-700 bg-forest-50"><tr>
            <th className="px-3 py-2">Agent</th><th className="px-3 py-2">Rôle</th><th className="px-3 py-2">Arrivée</th><th className="px-3 py-2">Départ</th><th className="px-3 py-2">Durée</th></tr></thead>
          <tbody>
            {data.records.length === 0 && <tr><td colSpan={5} className="px-3 py-4 text-forest-700">Aucun pointage sur la période.</td></tr>}
            {data.records.map((r) => (
              <tr key={r.id} className="border-t border-forest-100">
                <td className="px-3 py-2 text-forest-900">{r.user_name}</td>
                <td className="px-3 py-2 text-forest-700">{ROLE_LABELS[r.role] || r.role}</td>
                <td className="px-3 py-2">{dt(r.clock_in)}</td>
                <td className="px-3 py-2">{r.clock_out ? dt(r.clock_out) : '—'}</td>
                <td className="px-3 py-2">{dur(r.minutes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
