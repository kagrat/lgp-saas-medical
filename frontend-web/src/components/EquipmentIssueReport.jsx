import { useEffect, useState } from 'react'
import api, { getErrorMessage } from '../api/client'

/** Signalement d'une panne d'equipement: alerte la maintenance et l'administration. */
export default function EquipmentIssueReport() {
  const [items, setItems] = useState([])
  const [equipmentId, setEquipmentId] = useState('')
  const [description, setDescription] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  useEffect(() => {
    api.get('/equipment/reportable').then(({ data }) => setItems(data))
      .catch((err) => setError(getErrorMessage(err, 'Impossible de charger la liste des équipements.')))
  }, [])

  async function submit(e) {
    e.preventDefault()
    setError(''); setMessage(''); setSending(true)
    try {
      await api.post(`/equipment/${equipmentId}/report-issue`, { description: description.trim() })
      setMessage('Panne signalée : la maintenance a été alertée.')
      setDescription(''); setEquipmentId('')
    } catch (err) {
      setError(getErrorMessage(err, "Impossible d'envoyer le signalement."))
    } finally { setSending(false) }
  }

  return (
    <form onSubmit={submit} className="max-w-xl">
      <h2 className="font-display text-xl font-semibold text-forest-900 mb-4">Signaler une panne</h2>
      {message && <p role="status" className="text-forest-900 bg-forest-50 border border-forest-300 rounded-lg p-3 mb-3 text-sm">{message}</p>}
      {error && <p role="alert" className="text-clay-600 mb-3 text-sm">{error}</p>}
      {items.length === 0 && !error && <p className="text-sm text-forest-700 mb-3">Aucun équipement n'est encore enregistré dans l'établissement.</p>}
      <label className="block text-sm text-forest-900 mb-1" htmlFor="eq">Équipement</label>
      <select id="eq" required value={equipmentId} onChange={(e) => setEquipmentId(e.target.value)}
        className="w-full rounded-lg border border-forest-100 px-3 py-2 text-sm bg-white mb-3">
        <option value="">Choisir…</option>
        {items.map((i) => <option key={i.id} value={i.id}>{i.name}{i.department_name ? ` (${i.department_name})` : ''}</option>)}
      </select>
      <label className="block text-sm text-forest-900 mb-1" htmlFor="desc">Description du problème</label>
      <textarea id="desc" required minLength={3} maxLength={500} rows={4} value={description}
        onChange={(e) => setDescription(e.target.value)}
        className="w-full rounded-lg border border-forest-100 px-3 py-2 text-sm mb-3" />
      <button disabled={sending || !equipmentId || description.trim().length < 3}
        className="rounded-full bg-[var(--portal-accent)] text-white px-5 py-2 text-sm font-semibold disabled:opacity-50">
        {sending ? 'Envoi…' : 'Envoyer le signalement'}
      </button>
    </form>
  )
}
