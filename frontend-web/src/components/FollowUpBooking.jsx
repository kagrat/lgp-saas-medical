import { useEffect, useState } from 'react'
import { CalendarPlus } from 'lucide-react'
import api, { getErrorMessage } from '../api/client'

/**
 * Rendez-vous de suivi (retour de M. Faustin): apres une consultation, le medecin
 * programme lui-meme le prochain rendez-vous du patient. Seuls les creneaux reellement
 * libres de SON agenda sont proposes (le serveur revalide, et previent le patient).
 */
export default function FollowUpBooking({ patientId, patientName }) {
  const [open, setOpen] = useState(false)
  const [doctorId, setDoctorId] = useState(null)
  const [date, setDate] = useState('')
  const [slots, setSlots] = useState(null)
  const [hasAvailability, setHasAvailability] = useState(true)
  const [selected, setSelected] = useState('')
  const [notes, setNotes] = useState('')
  const [loadingSlots, setLoadingSlots] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  useEffect(() => {
    if (!open || doctorId) return
    api.get('/doctors/me').then(({ data }) => setDoctorId(data.id)).catch((err) => setError(getErrorMessage(err, 'Profil médecin introuvable.')))
  }, [open, doctorId])

  // Changer de patient remet le formulaire a zero.
  useEffect(() => {
    setOpen(false); setDate(''); setSlots(null); setSelected(''); setNotes(''); setError(''); setDone('')
  }, [patientId])

  async function loadSlots(e) {
    e.preventDefault()
    if (!date || !doctorId) return
    setLoadingSlots(true)
    setError('')
    setSelected('')
    try {
      const { data } = await api.get('/appointments/available-slots', { params: { doctor_id: doctorId, target_date: date } })
      setSlots(data.slots)
      setHasAvailability(data.has_availability_configured)
    } catch (err) {
      setError(getErrorMessage(err, 'Impossible de charger les créneaux libres.'))
    } finally {
      setLoadingSlots(false)
    }
  }

  async function submit() {
    if (!selected) return
    setSaving(true)
    setError('')
    try {
      await api.post('/appointments/follow-up', {
        patient_id: patientId,
        scheduled_at: selected,
        notes: notes.trim() || null,
      })
      setDone(`Rendez-vous de suivi programmé pour ${patientName} le ${new Date(selected).toLocaleDateString('fr-FR')} à ${new Date(selected).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}. Le patient a été prévenu.`)
      setOpen(false); setSlots(null); setSelected(''); setNotes(''); setDate('')
    } catch (err) {
      setError(getErrorMessage(err, 'Impossible de programmer ce rendez-vous.'))
      // Creneau pris entre-temps: on rafraichit la liste.
      if (err?.response?.status === 409 && date) loadSlots({ preventDefault() {} })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mb-4 rounded-xl border border-forest-100 bg-forest-50 p-4">
      {done && <p role="status" className="text-sm text-primary-700 font-medium mb-2">{done}</p>}
      {!open ? (
        <button onClick={() => { setOpen(true); setDone('') }}
          className="inline-flex items-center gap-2 rounded-full bg-primary-700 text-white px-5 py-2 text-sm font-medium hover:bg-primary-900 transition">
          <CalendarPlus className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          Programmer un rendez-vous de suivi
        </button>
      ) : (
        <div>
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-medium text-forest-900">Rendez-vous de suivi pour {patientName}</p>
            <button onClick={() => setOpen(false)} className="text-xs text-forest-700 hover:underline">Annuler</button>
          </div>
          <form onSubmit={loadSlots} className="flex items-end gap-2 mb-3">
            <div>
              <label htmlFor="followup-date" className="block text-xs text-forest-700 mb-1">Date</label>
              <input id="followup-date" type="date" required value={date} min={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setDate(e.target.value)}
                className="rounded-lg border border-forest-100 px-3 py-1.5 text-sm bg-white" />
            </div>
            <button type="submit" disabled={loadingSlots || !doctorId}
              className="rounded-full border border-forest-300 px-4 py-1.5 text-sm hover:bg-white transition disabled:opacity-50">
              {loadingSlots ? '...' : 'Voir les créneaux libres'}
            </button>
          </form>
          {slots && slots.length === 0 && (
            <p className="text-sm text-forest-700 mb-3">
              {hasAvailability ? 'Aucun créneau libre ce jour-là. Essaie une autre date.' : "Tu n'as pas encore configuré tes horaires (menu « Ma disponibilité »)."}
            </p>
          )}
          {slots && slots.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-3" role="radiogroup" aria-label="Créneaux libres">
              {slots.map((s) => (
                <button key={s.slot_start} type="button" role="radio" aria-checked={selected === s.slot_start}
                  onClick={() => setSelected(s.slot_start)}
                  className={`rounded-full border px-4 py-1.5 text-sm transition ${selected === s.slot_start ? 'bg-primary-700 text-white border-transparent' : 'border-forest-300 bg-white text-forest-900 hover:bg-forest-50'}`}>
                  {new Date(s.slot_start).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                </button>
              ))}
            </div>
          )}
          {selected && (
            <div className="space-y-3">
              <input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)}
                placeholder="Motif ou consigne pour le patient (optionnel)"
                className="w-full rounded-lg border border-forest-100 px-3 py-2 text-sm bg-white" />
              <button onClick={submit} disabled={saving}
                className="rounded-full bg-primary-700 text-white px-5 py-2 text-sm font-medium hover:bg-primary-900 transition disabled:opacity-50">
                {saving ? 'Enregistrement...' : 'Confirmer le rendez-vous'}
              </button>
            </div>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-clay-600 text-sm mt-2">{error}</p>}
    </div>
  )
}
