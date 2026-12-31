import { useNavigate } from 'react-router-dom'
import { UserRound, RefreshCw } from 'lucide-react'
import { getRole, clearSession } from '../api/client'
import { Link } from 'react-router-dom'

const ROLE_LINKS = {
  establishment_admin: { to: '/admin-etablissement', label: 'Mon établissement' },
  doctor: { to: '/mon-espace-medecin', label: 'Mon espace' },
  pharmacist: { to: '/mon-espace-pharmacie', label: 'Mon espace' },
  lab_technician: { to: '/mon-espace-laboratoire', label: 'Mon espace' },
  secretary: { to: '/mon-espace-secretariat', label: 'Mon espace' },
  super_admin: { to: '/super-admin', label: 'Super Admin' },
  // NOUVEAU (gestion interne complete, demande M. Faustin):
  hr_manager: { to: '/mon-espace-rh', label: 'Mon espace' },
  nurse: { to: '/mon-espace-infirmier', label: 'Mon espace' },
  receptionist: { to: '/mon-espace-accueil', label: 'Mon espace' },
  accountant: { to: '/mon-espace-comptabilite', label: 'Mon espace' },
  department_head: { to: '/mon-espace-chef-service', label: 'Mon espace' },
  midwife: { to: '/mon-espace-sage-femme', label: 'Mon espace' },
  anesthetist: { to: '/mon-espace-anesthesiste', label: 'Mon espace' },
  physiotherapist: { to: '/mon-espace-kine', label: 'Mon espace' },
  radiologist: { to: '/mon-espace-radiologie', label: 'Mon espace' },
  maintenance_agent: { to: '/mon-espace-maintenance', label: 'Mon espace' },
}

export default function DesktopNavbar() {
  const navigate = useNavigate()
  const role = getRole()

  function handleLogout() {
    clearSession()
    navigate('/')
  }

  if (!role) return null

  const link = ROLE_LINKS[role]

  return (
    <header className="border-b border-forest-100 bg-primary-900">
      <div className="max-w-6xl mx-auto flex items-center justify-between px-6 py-3">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-500" aria-hidden="true"></span>
          <span className="font-display text-lg font-semibold text-white">SpeedSanté+</span>
        </div>
        <nav className="flex items-center gap-5 text-sm font-medium text-forest-100">
          {link && <Link to={link.to} className="hover:text-white">{link.label}</Link>}
          <Link to="/support" className="hover:text-white">Support</Link>
          <button
            onClick={() => window.location.reload()}
            className="hover:text-white"
            aria-label="Actualiser"
            title="Actualiser"
          >
            <RefreshCw className="w-4.5 h-4.5" strokeWidth={1.75} />
          </button>
          <Link to="/profil" className="hover:text-white" aria-label="Mon profil">
            <UserRound className="w-5 h-5" strokeWidth={1.75} />
          </Link>
          <button onClick={handleLogout} className="px-4 py-1.5 rounded-full border border-forest-300 text-white hover:bg-primary-700 transition">
            Déconnexion
          </button>
        </nav>
      </div>
    </header>
  )
}
