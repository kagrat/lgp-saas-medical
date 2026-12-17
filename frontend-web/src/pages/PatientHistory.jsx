import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Calendar, Package, FlaskConical } from 'lucide-react'
import api, { getErrorMessage } from '../api/client'
import { AppointmentStatusBadge } from '../components/AppointmentStatusUI'
import { StatusBadge } from '../components/OrderStatus'
import { LabStatusBadge } from '../components/LabStatus'

/**
 * "Mon historique" (retour de M. Faustin: l'historique du patient doit afficher
 * ce qu'il a fait, a quelle date, puis chez qui). Une seule chronologie du plus
 * recent au plus ancien: rendez-vous, commandes de pharmacie et analyses.
 * Liste paginee cote serveur ("Voir plus").
 */
const PAGE = 20

const KINDS = {
  appointment: { icon: Calendar, label: 'Rendez-vous', link: '/mes-rendez-vous', Badge: AppointmentStatusBadge },
  pharmacy_order: { icon: Package, label: 'Commande pharmacie', link: '/mes-commandes-pharmacie', Badge: StatusBadge },
  lab_test: { icon: FlaskConical, label: 'Analyse', link: '/mes-analyses', Badge: LabStatusBadge },
}

function formatWhen(iso) {
  const d = new Date(iso)
  return `${d.toLocaleDateString('fr-FR')} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
}

export default function PatientHistory() {
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadPage = useCallback(async (offset) => {
    setLoading(true)
    setError('')
    try {
      const { data } = await api.get('/patients/me/history', { params: { limit: PAGE, offset } })
      setTotal(data.total)
      setItems((prev) => (offset === 0 ? data.items : [...prev, ...data.items]))
    } catch (err) {
      setError(getErrorMessage(err, 'Impossible de charger ton historique.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadPage(0)
  }, [loadPage])

  return (
    <div className="max-w-4xl mx-auto px-6 py-14">
      <h1 className="font-display text-3xl font-semibold text-forest-900 mb-2">Mon historique</h1>
      <p className="text-sm text-forest-700 mb-8">Ce que tu as fait sur la plateforme, quand, et chez qui.</p>

      {error && (
        <div role="alert" className="rounded-xl border border-clay-500/30 bg-clay-500/10 p-4 text-sm text-clay-600 flex items-center justify-between gap-3 mb-4">
          <span>{error}</span>
          <button onClick={() => loadPage(items.length)} className="rounded-full border border-clay-500/40 px-3 py-1 text-xs font-medium hover:bg-clay-500/10">Réessayer</button>
        </div>
      )}
      {loading && items.length === 0 && !error && (
        <div className="space-y-3" role="status" aria-label="Chargement">
          {[0, 1, 2].map((i) => <div key={i} className="h-16 rounded-xl bg-forest-50 animate-pulse" />)}
        </div>
      )}
      {!loading && !error && items.length === 0 && (
        <p className="text-forest-700">Rien pour le moment. Tes rendez-vous, commandes et analyses apparaîtront ici.</p>
      )}

      <ol className="space-y-3">
        {items.map((item, i) => {
          const kind = KINDS[item.kind] || KINDS.appointment
          const Icon = kind.icon
          const who = [item.doctor_name, item.establishment_name].filter(Boolean).join(' · ')
          return (
            <li key={`${item.kind}-${item.occurred_at}-${i}`}>
              <Link to={kind.link} className="rounded-xl border border-forest-100 bg-white p-4 flex items-start gap-4 hover:bg-forest-50 transition">
                <span className="w-10 h-10 rounded-full bg-primary-50 flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5 text-primary-700" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-forest-900 font-medium">
                    {item.kind === 'lab_test' ? `Analyse : ${item.title}` : item.title}
                    {item.reference && <span className="text-xs text-forest-700 font-normal"> · {item.reference}</span>}
                  </span>
                  <span className="block text-xs text-forest-700 mt-0.5">{formatWhen(item.occurred_at)}</span>
                  {who && <span className="block text-sm text-forest-700 mt-0.5">Chez : {who}</span>}
                </span>
                <kind.Badge status={item.status} />
              </Link>
            </li>
          )
        })}
      </ol>

      {!error && items.length < total && (
        <button
          onClick={() => loadPage(items.length)}
          disabled={loading}
          className="mt-4 rounded-full border border-forest-100 bg-white px-5 py-2 text-sm text-forest-900 hover:bg-forest-50 disabled:opacity-50"
        >
          {loading ? 'Chargement…' : `Voir plus (${total - items.length})`}
        </button>
      )}
    </div>
  )
}
