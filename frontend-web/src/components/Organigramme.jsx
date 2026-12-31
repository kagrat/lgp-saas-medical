import { useEffect, useState } from 'react'
import api, { getErrorMessage } from '../api/client'
import { ROLE_LABELS } from '../utils/roles'

/** Organigramme de l'etablissement: direction > services (chef + equipe) > personnel non affecte. */
export default function Organigramme() {
  const [org, setOrg] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api.get('/hr/organigramme').then(({ data }) => setOrg(data))
      .catch((err) => setError(getErrorMessage(err, "Impossible de charger l'organigramme.")))
  }, [])

  if (error) return <p className="text-clay-600">{error}</p>
  if (!org) return <p className="text-forest-700">Chargement…</p>

  const Person = ({ p, head }) => (
    <li className={`rounded-lg border px-3 py-2 text-sm ${head ? 'border-primary-700 bg-primary-700/5' : 'border-forest-100 bg-white'}`}>
      <span className="font-medium text-forest-900">{p.name}</span>
      <span className="block text-xs text-forest-700">{p.position || ROLE_LABELS[p.role] || p.role}</span>
    </li>
  )

  return (
    <div>
      <h2 className="font-display text-xl font-semibold text-forest-900 mb-1">Organigramme</h2>
      <p className="text-sm text-forest-700 mb-5">{org.establishment}</p>

      <div className="rounded-xl border border-forest-100 bg-white p-4 mb-5">
        <p className="text-xs uppercase tracking-wide text-forest-700 mb-2">Direction</p>
        <ul className="flex flex-wrap gap-2">
          {org.direction.length === 0 && <li className="text-sm text-forest-700">Non renseignée</li>}
          {org.direction.map((p) => <Person key={p.user_id} p={p} head />)}
        </ul>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        {org.services.length === 0 && <p className="text-sm text-forest-700">Aucun service créé pour le moment.</p>}
        {org.services.map((s) => (
          <section key={s.id} className="rounded-xl border border-forest-100 bg-forest-50/40 p-4">
            <h3 className="font-display text-lg text-forest-900 font-semibold mb-2">{s.name}</h3>
            <p className="text-xs uppercase tracking-wide text-forest-700 mb-1">Chef de service</p>
            <ul className="mb-3">
              {s.head ? <Person p={{ ...s.head, position: 'Chef de service' }} head /> : <li className="text-sm text-forest-700">Non désigné</li>}
            </ul>
            <p className="text-xs uppercase tracking-wide text-forest-700 mb-1">Équipe ({s.members.length})</p>
            <ul className="space-y-1.5">
              {s.members.length === 0 && <li className="text-sm text-forest-700">Aucun membre affecté</li>}
              {s.members.map((m) => <Person key={m.user_id} p={m} />)}
            </ul>
          </section>
        ))}
      </div>

      {org.unassigned.length > 0 && (
        <div className="rounded-xl border border-dashed border-forest-300 p-4 mt-5">
          <p className="text-xs uppercase tracking-wide text-forest-700 mb-2">Personnel non affecté à un service</p>
          <ul className="flex flex-wrap gap-2">{org.unassigned.map((p) => <Person key={p.user_id} p={p} />)}</ul>
        </div>
      )}
    </div>
  )
}
