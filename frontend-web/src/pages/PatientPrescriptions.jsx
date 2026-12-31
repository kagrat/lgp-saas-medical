import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import api, { getErrorMessage } from '../api/client'
import { printPrescription, downloadPrescriptionPdf } from '../utils/pdf'

/**
 * "Mes ordonnances" = la SEULE maison des ordonnances (retour de M. Faustin:
 * elles s'affichaient aussi dans "Mon dossier patient"). Le dossier renvoie
 * ici avec ?doc=<id> pour ouvrir directement la bonne ordonnance.
 * Liste paginee cote serveur ("Voir plus"), jamais tout charge d'un coup.
 */
const PAGE = 20

export default function PatientPrescriptions() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const focusId = searchParams.get('doc')
  const [prescriptions, setPrescriptions] = useState([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [expandedId, setExpandedId] = useState(focusId)
  const [error, setError] = useState('')
  const [focusDoc, setFocusDoc] = useState(null)
  const focusRef = useRef(null)

  const loadPage = useCallback(async (offset) => {
    setLoading(true)
    setError('')
    try {
      // On demande PAGE + 1 element: le dernier ne sert qu'a savoir s'il reste une page.
      const { data } = await api.get('/health-records/mine', {
        params: { document_type: 'prescription', limit: PAGE + 1, offset },
      })
      setHasMore(data.length > PAGE)
      const page = data.slice(0, PAGE)
      setPrescriptions((prev) => {
        const seen = new Set(prev.map((d) => d.id))
        return [...prev, ...page.filter((d) => !seen.has(d.id))]
      })
    } catch (err) {
      setError(getErrorMessage(err, 'Impossible de charger tes ordonnances.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadPage(0)
  }, [loadPage])

  // Lien profond depuis le dossier: l'ordonnance ciblee peut etre hors de la premiere page.
  useEffect(() => {
    if (!focusId) return
    let cancelled = false
    api.get(`/health-records/mine/documents/${encodeURIComponent(focusId)}`)
      .then(({ data }) => { if (!cancelled && data.document_type === 'prescription') setFocusDoc(data) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [focusId])

  useEffect(() => {
    if (focusDoc && focusRef.current) focusRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [focusDoc])

  const [myName, setMyName] = useState('')
  useEffect(() => {
    api.get('/auth/me').then(({ data }) => setMyName(data.full_name || '')).catch(() => {})
  }, [])
  const patientName = () => myName

  const shown = focusDoc ? [focusDoc, ...prescriptions.filter((d) => d.id !== focusDoc.id)] : prescriptions

  return (
    <div className="max-w-4xl mx-auto px-6 py-14">
      <h1 className="font-display text-3xl font-semibold text-forest-900 mb-8">Mes ordonnances</h1>
      {error && (
        <div role="alert" className="rounded-xl border border-clay-500/30 bg-clay-500/10 p-4 text-sm text-clay-600 flex items-center justify-between gap-3 mb-4">
          <span>{error}</span>
          <button onClick={() => loadPage(prescriptions.length)} className="rounded-full border border-clay-500/40 px-3 py-1 text-xs font-medium hover:bg-clay-500/10">Réessayer</button>
        </div>
      )}
      {loading && shown.length === 0 && !error && (
        <div className="space-y-3" role="status" aria-label="Chargement">
          {[0, 1].map((i) => <div key={i} className="h-16 rounded-xl bg-forest-50 animate-pulse" />)}
        </div>
      )}
      {!loading && !error && shown.length === 0 && (
        <p className="text-forest-700">Aucune ordonnance pour le moment. Après une consultation, ton ordonnance apparaîtra ici.</p>
      )}

      <div className="space-y-3">
        {shown.map((doc) => (
          <div
            key={doc.id}
            ref={focusDoc && doc.id === focusDoc.id ? focusRef : null}
            className={`rounded-xl border bg-white p-4 ${focusDoc && doc.id === focusDoc.id ? 'border-primary-700' : 'border-forest-100'}`}
          >
            <div className="flex items-center justify-between mb-2">
              <p className="text-forest-900 font-medium">{doc.title}</p>
              <div className="flex items-center gap-3">
                <button onClick={() => setExpandedId(expandedId === doc.id ? null : doc.id)} aria-expanded={expandedId === doc.id} className="text-xs text-primary-700 hover:underline">
                  {expandedId === doc.id ? 'Masquer' : 'Voir'}
                </button>
                <button onClick={() => printPrescription({ doc, patientName: patientName(doc) })} className="text-xs text-primary-700 hover:underline">
                  Imprimer
                </button>
                <button onClick={() => downloadPrescriptionPdf({ doc, patientName: patientName(doc) })} className="text-xs text-amber-600 hover:underline">
                  Télécharger PDF
                </button>
              </div>
            </div>
            <p className="text-xs text-forest-700">
              <span className="font-medium text-forest-900">N° dossier : {doc.dossier_number || '—'}</span> - {doc.doctor_name} - {doc.establishment_name} - {new Date(doc.created_at).toLocaleDateString('fr-FR')}
            </p>
            {expandedId === doc.id && (
              <p className="text-sm text-forest-700 mt-2 pt-2 border-t border-forest-100 whitespace-pre-wrap">{doc.content}</p>
            )}
            {doc.prescription_items && doc.prescription_items.length > 0 && (
              <div className="mt-3 pt-3 border-t border-forest-100">
                <p className="text-xs text-forest-700 mb-2">{doc.prescription_items.map((i) => i.medication_name).join(', ')}</p>
                <button
                  onClick={() => navigate('/pharmacie', { state: { prescriptionDocumentId: doc.id, prescriptionItems: doc.prescription_items } })}
                  className="rounded-full bg-amber-500 text-forest-900 px-4 py-1.5 text-sm font-semibold hover:bg-amber-400 transition"
                >
                  Commander en pharmacie
                </button>
              </div>
            )}
            {/* NOUVEAU (demande explicite de M. Faustin: "vu que le
                docteur peut commander les analyses avec ordonnance, le
                patient doit avoir la main pour utiliser ces ordonnances
                pour commander ces analyses"). Meme principe que la
                pharmacie, pour les analyses de laboratoire prescrites. */}
            {doc.prescription_lab_items && doc.prescription_lab_items.length > 0 && (
              <div className="mt-3 pt-3 border-t border-forest-100">
                <p className="text-xs text-forest-700 mb-2">{doc.prescription_lab_items.map((i) => i.test_name).join(', ')}</p>
                <button
                  onClick={() => navigate('/laboratoire', { state: { prescriptionDocumentId: doc.id, prescriptionLabItems: doc.prescription_lab_items } })}
                  className="rounded-full bg-amber-500 text-forest-900 px-4 py-1.5 text-sm font-semibold hover:bg-amber-400 transition"
                >
                  Commander cette analyse
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
      {hasMore && !error && (
        <button
          onClick={() => loadPage(prescriptions.length)}
          disabled={loading}
          className="mt-4 rounded-full border border-forest-100 bg-white px-5 py-2 text-sm text-forest-900 hover:bg-forest-50 disabled:opacity-50"
        >
          {loading ? 'Chargement…' : 'Voir plus'}
        </button>
      )}
    </div>
  )
}
