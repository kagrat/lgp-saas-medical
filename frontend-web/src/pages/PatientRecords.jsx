import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import api, { getErrorMessage } from '../api/client'
import { DocumentTypeBadge } from '../components/DocumentType'
import { downloadDocumentAsPdf } from '../utils/pdf'

/**
 * "Mon dossier patient" = VUE D'ENSEMBLE (retour de M. Faustin: les
 * ordonnances s'affichaient ici ET dans "Mes ordonnances", tout etait
 * melange). Meme principe que Mon espace sante (FR), l'application NHS
 * (UK) et l'ePA (DE): chaque information a UNE seule maison.
 *
 *  - Resume de sante: allergies / antecedents (affiche seulement s'il y en a).
 *  - Mes consultations: chronologie. Chaque consultation montre sa note et
 *    RENVOIE vers "Mes ordonnances" (jamais de copie du contenu).
 *  - Autres documents: certificats, comptes rendus, hospitalisation...
 *    filtre par type + recherche. Les ordonnances n'y figurent pas.
 *
 * Performance: les listes sont legeres (sans contenu) et paginees cote
 * serveur; le contenu d'un document n'est charge qu'a son ouverture.
 */

const GROUPS = [
  { key: '', label: 'Tous' },
  { key: 'certificate', label: 'Certificats' },
  { key: 'result', label: 'Résultats' },
  { key: 'hospitalization', label: 'Hospitalisation' },
  { key: 'other', label: 'Autres' },
]
const CONSULT_PAGE = 10
const DOC_PAGE = 20

const FLAG_STYLES = {
  allergy: 'bg-clay-500/10 text-clay-600',
  antecedent: 'bg-amber-500/10 text-amber-600',
  other: 'bg-forest-50 text-forest-700',
}
const FLAG_LABELS = { allergy: 'Allergie', antecedent: 'Antécédent', other: 'Information' }

function formatDate(iso) {
  return new Date(iso).toLocaleDateString('fr-FR')
}
function formatTime(iso) {
  return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
}

function Skeleton({ lines = 3 }) {
  return (
    <div className="space-y-3" role="status" aria-label="Chargement">
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="h-16 rounded-xl bg-forest-50 animate-pulse" />
      ))}
    </div>
  )
}

function SectionError({ message, onRetry }) {
  return (
    <div role="alert" className="rounded-xl border border-clay-500/30 bg-clay-500/10 p-4 text-sm text-clay-600 flex items-center justify-between gap-3">
      <span>{message}</span>
      <button onClick={onRetry} className="rounded-full border border-clay-500/40 px-3 py-1 text-xs font-medium hover:bg-clay-500/10">
        Réessayer
      </button>
    </div>
  )
}

/**
 * Charge un document complet (contenu inclus) seulement a l'ouverture,
 * puis le garde en memoire pour ne pas le redemander.
 */
function useDocumentContent() {
  const [cache, setCache] = useState({})
  const [errors, setErrors] = useState({})
  const [loading, setLoading] = useState({})
  const pending = useRef(new Set())

  const load = useCallback(async (id) => {
    if (pending.current.has(id)) return null
    pending.current.add(id)
    setLoading((l) => ({ ...l, [id]: true }))
    setErrors((e) => ({ ...e, [id]: '' }))
    try {
      const { data } = await api.get(`/health-records/mine/documents/${id}`)
      setCache((c) => ({ ...c, [id]: data }))
      return data
    } catch (err) {
      setErrors((e) => ({ ...e, [id]: getErrorMessage(err, 'Impossible de charger ce document.') }))
      return null
    } finally {
      pending.current.delete(id)
      setLoading((l) => ({ ...l, [id]: false }))
    }
  }, [])

  return { cache, errors, loading, load }
}

function downloadPdf(doc) {
  downloadDocumentAsPdf({
    title: doc.title,
    subtitle: doc.document_type,
    dossierNumber: doc.dossier_number,
    meta: [
      `Médecin: ${doc.doctor_name}`,
      `Établissement: ${doc.establishment_name}`,
      `Date: ${formatDate(doc.created_at)}`,
    ],
    content: doc.content,
    filename: `${doc.title.replace(/[^a-z0-9]/gi, '_')}.pdf`,
  })
}

/** Ligne de document avec ouverture a la demande + telechargement PDF. */
function DocumentRow({ doc, content }) {
  const [open, setOpen] = useState(false)
  const full = content.cache[doc.id]

  async function toggle() {
    const next = !open
    setOpen(next)
    if (next && !full) await content.load(doc.id)
  }

  async function pdf() {
    const data = full || (await content.load(doc.id))
    if (data) downloadPdf(data)
  }

  return (
    <div className="rounded-xl border border-forest-100 bg-white p-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-forest-900 font-medium">{doc.title}</p>
        <div className="flex items-center gap-3">
          <DocumentTypeBadge type={doc.document_type} />
          <button onClick={toggle} aria-expanded={open} className="text-xs text-primary-700 hover:underline">
            {open ? 'Masquer' : 'Voir'}
          </button>
          <button onClick={pdf} disabled={content.loading[doc.id]} className="text-xs text-amber-600 hover:underline disabled:opacity-50">
            Télécharger PDF
          </button>
        </div>
      </div>
      <p className="text-xs text-forest-700 mt-1">
        <span className="font-medium text-forest-900">N° dossier : {doc.dossier_number || '—'}</span>
        {' · '}{doc.doctor_name}{' · '}{doc.establishment_name}{' · '}{formatDate(doc.created_at)}
      </p>
      {open && (
        <div className="mt-2 pt-2 border-t border-forest-100">
          {content.loading[doc.id] && <p className="text-sm text-forest-700">Chargement…</p>}
          {content.errors[doc.id] && <SectionError message={content.errors[doc.id]} onRetry={() => content.load(doc.id)} />}
          {full && <p className="text-sm text-forest-700 whitespace-pre-wrap">{full.content}</p>}
        </div>
      )}
    </div>
  )
}

function HealthSummary({ flags }) {
  if (!flags || flags.length === 0) return null
  return (
    <section className="mb-8" aria-labelledby="resume-sante">
      <h2 id="resume-sante" className="font-display text-xl font-semibold text-forest-900 mb-3">Résumé de santé</h2>
      <div className="rounded-xl border border-forest-100 bg-white p-4 flex flex-wrap gap-2">
        {flags.map((f) => (
          <span key={f.id} className={`text-xs px-3 py-1 rounded-full font-medium ${FLAG_STYLES[f.flag_type] || FLAG_STYLES.other}`}>
            {FLAG_LABELS[f.flag_type] || FLAG_LABELS.other} : {f.label}
          </span>
        ))}
      </div>
    </section>
  )
}

function Consultations({ total, content }) {
  const navigate = useNavigate()
  const [items, setItems] = useState([])
  const [count, setCount] = useState(total)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadPage = useCallback(async (offset) => {
    setLoading(true)
    setError('')
    try {
      const { data } = await api.get('/health-records/mine/consultations', { params: { limit: CONSULT_PAGE, offset } })
      setCount(data.total)
      setItems((prev) => {
        const seen = new Set(prev.map((c) => c.appointment_id))
        return [...prev, ...data.items.filter((c) => !seen.has(c.appointment_id))]
      })
    } catch (err) {
      setError(getErrorMessage(err, 'Impossible de charger tes consultations.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadPage(0)
  }, [loadPage])

  function openPrescriptions(c) {
    const first = c.prescription_ids[0]
    navigate(first ? `/mes-ordonnances?doc=${encodeURIComponent(first)}` : '/mes-ordonnances')
  }

  return (
    <section className="mb-10" aria-labelledby="mes-consultations">
      <h2 id="mes-consultations" className="font-display text-xl font-semibold text-forest-900 mb-3">Mes consultations</h2>
      {error && <SectionError message={error} onRetry={() => loadPage(items.length)} />}
      {!error && loading && items.length === 0 && <Skeleton lines={2} />}
      {!error && !loading && items.length === 0 && (
        <p className="text-sm text-forest-700">Aucune consultation enregistrée pour le moment.</p>
      )}
      <div className="space-y-3">
        {items.map((c) => (
          <div key={c.appointment_id} className="rounded-xl border border-forest-100 bg-white p-4">
            <p className="text-forest-900 font-medium">{formatDate(c.scheduled_at)} à {formatTime(c.scheduled_at)}</p>
            <p className="text-xs text-forest-700 mt-0.5">
              <span className="font-medium text-forest-900">N° dossier : {c.dossier_number || '—'}</span>
              {' · '}{c.doctor_name}{' · '}{c.establishment_name}
            </p>
            {c.notes.length > 0 && (
              <div className="mt-3 space-y-2">
                {c.notes.map((n) => <DocumentRow key={n.id} doc={n} content={content} />)}
              </div>
            )}
            {c.prescription_ids.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {c.medication_count > 0 && (
                  <span className="text-xs px-3 py-1 rounded-full bg-amber-500/10 text-amber-600 font-medium">
                    Ordonnance : {c.medication_count} médicament{c.medication_count > 1 ? 's' : ''}
                  </span>
                )}
                {c.lab_item_count > 0 && (
                  <span className="text-xs px-3 py-1 rounded-full bg-success-500/10 text-success-700 font-medium">
                    Analyses prescrites : {c.lab_item_count}
                  </span>
                )}
                {c.medication_count === 0 && c.lab_item_count === 0 && (
                  <span className="text-xs px-3 py-1 rounded-full bg-amber-500/10 text-amber-600 font-medium">Ordonnance</span>
                )}
                <button onClick={() => openPrescriptions(c)} className="text-xs text-primary-700 hover:underline">
                  Voir dans Mes ordonnances →
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
      {!error && items.length < count && (
        <button
          onClick={() => loadPage(items.length)}
          disabled={loading}
          className="mt-4 rounded-full border border-forest-100 bg-white px-5 py-2 text-sm text-forest-900 hover:bg-forest-50 disabled:opacity-50"
        >
          {loading ? 'Chargement…' : `Voir plus (${count - items.length})`}
        </button>
      )}
    </section>
  )
}

function OtherDocuments({ content }) {
  const [group, setGroup] = useState('')
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const requestId = useRef(0)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 350)
    return () => clearTimeout(t)
  }, [query])

  const loadPage = useCallback(async (offset, replace) => {
    const id = ++requestId.current
    setLoading(true)
    setError('')
    try {
      const params = { limit: DOC_PAGE, offset }
      if (group) params.group = group
      if (debounced) params.q = debounced
      const { data } = await api.get('/health-records/mine/documents', { params })
      if (id !== requestId.current) return // reponse perimee (filtre change entre-temps)
      setTotal(data.total)
      setItems((prev) => {
        if (replace) return data.items
        const seen = new Set(prev.map((d) => d.id))
        return [...prev, ...data.items.filter((d) => !seen.has(d.id))]
      })
    } catch (err) {
      if (id !== requestId.current) return
      setError(getErrorMessage(err, 'Impossible de charger tes documents.'))
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }, [group, debounced])

  useEffect(() => {
    loadPage(0, true)
  }, [loadPage])

  return (
    <section aria-labelledby="autres-documents">
      <h2 id="autres-documents" className="font-display text-xl font-semibold text-forest-900 mb-1">Autres documents</h2>
      <p className="text-sm text-forest-700 mb-3">
        Certificats, comptes rendus et documents d'hospitalisation. Tes ordonnances sont dans « Mes ordonnances », tes analyses dans « Mes analyses ».
      </p>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {GROUPS.map((g) => (
          <button
            key={g.key || 'all'}
            onClick={() => setGroup(g.key)}
            aria-pressed={group === g.key}
            className={`text-xs px-3 py-1.5 rounded-full border transition ${
              group === g.key ? 'bg-primary-700 text-white border-primary-700' : 'bg-white text-forest-700 border-forest-100 hover:bg-forest-50'
            }`}
          >
            {g.label}
          </button>
        ))}
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          maxLength={100}
          placeholder="Rechercher un document"
          aria-label="Rechercher un document"
          className="ml-auto rounded-full border border-forest-100 bg-white px-4 py-1.5 text-sm w-full sm:w-64"
        />
      </div>
      {error && <SectionError message={error} onRetry={() => loadPage(0, true)} />}
      {!error && loading && items.length === 0 && <Skeleton lines={2} />}
      {!error && !loading && items.length === 0 && (
        <p className="text-sm text-forest-700">
          {group || debounced ? 'Aucun document ne correspond à ta recherche.' : 'Aucun autre document pour le moment.'}
        </p>
      )}
      <div className="space-y-3">
        {items.map((d) => <DocumentRow key={d.id} doc={d} content={content} />)}
      </div>
      {!error && items.length < total && (
        <button
          onClick={() => loadPage(items.length, false)}
          disabled={loading}
          className="mt-4 rounded-full border border-forest-100 bg-white px-5 py-2 text-sm text-forest-900 hover:bg-forest-50 disabled:opacity-50"
        >
          {loading ? 'Chargement…' : `Voir plus (${total - items.length})`}
        </button>
      )}
    </section>
  )
}

export default function PatientRecords() {
  const [overview, setOverview] = useState(null)
  const [error, setError] = useState('')
  const content = useDocumentContent()

  const loadOverview = useCallback(async () => {
    setError('')
    try {
      const { data } = await api.get('/health-records/mine/overview')
      setOverview(data)
    } catch (err) {
      setError(getErrorMessage(err, 'Impossible de charger ton dossier.'))
    }
  }, [])

  useEffect(() => {
    loadOverview()
  }, [loadOverview])

  const isEmpty = overview
    && overview.consultations_count === 0 && overview.prescriptions_count === 0
    && overview.documents_count === 0 && overview.clinical_flags.length === 0

  return (
    <div className="max-w-4xl mx-auto px-6 py-14">
      <div className="flex items-baseline justify-between flex-wrap gap-2 mb-8">
        <h1 className="font-display text-3xl font-semibold text-forest-900">Mon dossier patient</h1>
        {overview?.dossier_number && (
          <p className="text-sm text-forest-700">N° dossier : <span className="font-medium text-forest-900">{overview.dossier_number}</span></p>
        )}
      </div>

      {error && <SectionError message={error} onRetry={loadOverview} />}
      {!error && !overview && <Skeleton lines={3} />}

      {overview && isEmpty && (
        <div className="rounded-xl border border-forest-100 bg-white p-6">
          <p className="text-forest-900 font-medium">Ton dossier est vide pour le moment</p>
          <p className="text-sm text-forest-700 mt-1">
            Après ta première consultation, tes notes et documents apparaîtront ici. Tes ordonnances seront dans « Mes ordonnances ».
          </p>
        </div>
      )}

      {overview && !isEmpty && (
        <>
          <HealthSummary flags={overview.clinical_flags} />
          <Consultations total={overview.consultations_count} content={content} />
          <OtherDocuments content={content} />
        </>
      )}
    </div>
  )
}
