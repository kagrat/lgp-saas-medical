import { useEffect, useState } from 'react'
import api, { getErrorMessage } from '../api/client'

const STATUSES = [['fonctionnel', 'Fonctionnel'], ['maintenance', 'En maintenance'], ['hors_service', 'Hors service']]

/** Espace de l'agent de maintenance: etat des equipements, notes d'intervention, prochaine echeance. */
export default function MaintenanceBoard() {
  const [items, setItems] = useState([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [savingId, setSavingId] = useState(null)

  async function load() {
    try { setItems((await api.get('/equipment/mine')).data) }
    catch (err) { setError(getErrorMessage(err, 'Impossible de charger les équipements.')) }
  }
  useEffect(() => { load() }, [])

  const edit = (id, patch) => setItems((l) => l.map((i) => (i.id === id ? { ...i, ...patch } : i)))

  async function save(i) {
    setSavingId(i.id); setError(''); setMessage('')
    try {
      await api.patch(`/equipment/${i.id}`, {
        name: i.name, category: i.category, department_id: i.department_id, status: i.status, notes: i.notes || null,
        last_maintenance_date: i.last_maintenance_date || null, next_maintenance_date: i.next_maintenance_date || null,
      })
      setMessage(`${i.name} : mis à jour.`)
      await load()
    } catch (err) { setError(getErrorMessage(err, 'Enregistrement impossible.')) }
    finally { setSavingId(null) }
  }

  return (
    <div>
      <h2 className="font-display text-xl font-semibold text-forest-900 mb-4">Équipements et maintenance</h2>
      {message && <p role="status" className="text-forest-900 bg-forest-50 border border-forest-300 rounded-lg p-3 mb-3 text-sm">{message}</p>}
      {error && <p role="alert" className="text-clay-600 mb-3 text-sm">{error}</p>}
      {items.length === 0 && !error && <p className="text-forest-700 text-sm">Aucun équipement enregistré. L'administrateur de l'établissement les ajoute.</p>}
      <div className="space-y-3">
        {items.map((i) => (
          <div key={i.id} className={`rounded-xl border bg-white p-4 ${i.maintenance_due ? 'border-amber-500' : 'border-forest-100'}`}>
            <div className="flex flex-wrap justify-between gap-2 mb-2">
              <p className="font-medium text-forest-900">{i.name} <span className="text-xs text-forest-700">{i.category || ''} {i.department_name ? `- ${i.department_name}` : ''}</span></p>
              {i.maintenance_due && <span className="text-xs font-semibold text-amber-700">Maintenance à effectuer</span>}
            </div>
            <div className="grid sm:grid-cols-3 gap-2 mb-2">
              <select value={i.status} onChange={(e) => edit(i.id, { status: e.target.value })} aria-label="Statut"
                className="rounded-lg border border-forest-100 px-3 py-2 text-sm bg-white">
                {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <label className="text-xs text-forest-700">Dernière maintenance
                <input type="date" value={i.last_maintenance_date || ''} onChange={(e) => edit(i.id, { last_maintenance_date: e.target.value })}
                  className="w-full rounded-lg border border-forest-100 px-2 py-1.5 text-sm" /></label>
              <label className="text-xs text-forest-700">Prochaine échéance
                <input type="date" value={i.next_maintenance_date || ''} onChange={(e) => edit(i.id, { next_maintenance_date: e.target.value })}
                  className="w-full rounded-lg border border-forest-100 px-2 py-1.5 text-sm" /></label>
            </div>
            <textarea rows={2} placeholder="Notes d'intervention" value={i.notes || ''} onChange={(e) => edit(i.id, { notes: e.target.value })}
              className="w-full rounded-lg border border-forest-100 px-3 py-2 text-sm mb-2" />
            <button onClick={() => save(i)} disabled={savingId === i.id}
              className="rounded-full bg-[var(--portal-accent)] text-white px-4 py-1.5 text-sm font-semibold disabled:opacity-50">
              {savingId === i.id ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
