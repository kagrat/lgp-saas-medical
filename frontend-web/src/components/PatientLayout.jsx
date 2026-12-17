import { useState } from 'react'
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom'
import { Home, Calendar, Package, FlaskConical, MessageCircle, Receipt, UserRound, LogOut, Menu, X, FileText, ClipboardList, History } from 'lucide-react'
import NotificationBell from './NotificationBell'
import UserProfileBadge from './UserProfileBadge'
import { clearSession } from '../api/client'
import logo from '../assets/logo-transparent.png'

// Menu allege (retour de M. Faustin: "les raccourcis de l'accueil doivent etre
// enleves du menu pour reduire la liste"): Medecins (/consultation), Pharmacies
// (/pharmacie) et Laboratoires (/laboratoire) s'ouvrent desormais depuis les
// cartes de l'Accueil. Ces pages restent des routes a part entiere, et
// "Accueil" reste surligne quand on s'y trouve.
const MENU_ITEMS = [
  { to: '/espace-patient', label: 'Accueil', icon: Home },
  { to: '/mes-rendez-vous', label: 'Mes rendez-vous', icon: Calendar },
  { to: '/mon-dossier', label: 'Mon dossier patient', icon: FileText },
  { to: '/mon-historique', label: 'Mon historique', icon: History },
  { to: '/mes-analyses', label: 'Mes analyses', icon: FlaskConical },
  { to: '/mes-ordonnances', label: 'Mes ordonnances', icon: ClipboardList },
  { to: '/mes-commandes-pharmacie', label: 'Mes commandes pharmacie', icon: Package },
  { to: '/messages', label: 'Messages', icon: MessageCircle },
  { to: '/mes-factures', label: 'Mes factures', icon: Receipt },
]

const HOME_SHORTCUT_PAGES = { '/consultation': 'Médecins', '/pharmacie': 'Pharmacies', '/laboratoire': 'Laboratoires' }

// Destination d'un clic sur une notification du patient, selon son type.
const NOTIFICATION_TARGETS = {
  patient_appointment: '/mes-rendez-vous',
  patient_order: '/mes-commandes-pharmacie',
  patient_message: '/messages',
}

/**
 * NOUVEAU (corrige une incoherence visuelle signalee): chrome du menu
 * lateral patient extrait en composant reutilisable independant du
 * routage (accepte des "children" plutot que de toujours utiliser
 * <Outlet/>). Permet a Profile.jsx de s'en servir aussi pour "Mon profil"
 * - avant ce correctif, cette page (partagee par tous les roles) faisait
 * quitter temporairement le menu lateral pour l'ancienne barre du haut,
 * ce qui donnait une impression d'aller-retour incoherente.
 */
export function PatientSidebarChrome({ children }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  function handleLogout() {
    clearSession()
    navigate('/connexion')
  }

  function closeMobileMenu() {
    setMobileMenuOpen(false)
  }

  const currentItem = MENU_ITEMS.find((item) => item.to === location.pathname)
  const pageTitle = currentItem ? currentItem.label : HOME_SHORTCUT_PAGES[location.pathname] || 'Mon profil'

  function openNotification(n) {
    const target = NOTIFICATION_TARGETS[n.notification_type]
    if (target) navigate(target)
  }

  return (
    <div className="flex h-screen bg-paper overflow-hidden" style={{ '--portal-accent': '#0F766E' }}>
      <div className="md:hidden fixed top-0 left-0 right-0 z-30 bg-primary-700 text-white flex items-center justify-between px-4 py-3">
        <button onClick={() => setMobileMenuOpen(true)} aria-label="Ouvrir le menu">
          <Menu className="w-6 h-6" strokeWidth={1.75} />
        </button>
        <span className="font-display text-base font-semibold">{pageTitle}</span>
        <span className="flex items-center gap-1">
          <span className="[&_svg]:text-white [&_button:hover]:bg-white/10"><NotificationBell scope="patient" onOpen={openNotification} /></span>
          <UserProfileBadge compact />
        </span>
      </div>

      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 bg-black/40 z-40" onClick={closeMobileMenu} aria-hidden="true"></div>
      )}

      <aside
        className={`w-64 shrink-0 bg-primary-700 text-white flex flex-col fixed inset-y-0 left-0 z-50 transition-transform duration-200 md:static md:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-6 py-6 border-b border-white/10 flex items-center justify-between">
          <div>
            {/* NOUVEAU (demande explicite de M. Faustin: "voici le logo
                de speedsante+ que tu vas utiliser dans le systeme"). */}
            <div className="bg-white rounded-lg px-3 py-2 inline-block mb-1">
              <img src={logo} alt="SpeedSanté+" className="h-7 w-auto" />
            </div>
            <p className="text-xs text-white/70 uppercase tracking-wide">Portail Patient</p>
          </div>
          <button onClick={closeMobileMenu} className="md:hidden" aria-label="Fermer le menu">
            <X className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>

        <nav className="flex-1 py-4 overflow-y-auto">
          {MENU_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={closeMobileMenu}
              className={({ isActive }) => {
                const active = isActive || (item.to === '/espace-patient' && location.pathname in HOME_SHORTCUT_PAGES)
                return `w-full flex items-center gap-3 px-6 py-3 text-sm font-medium transition ${
                  active ? 'bg-white/15 text-white border-r-4 border-white' : 'text-white/80 hover:bg-white/10 hover:text-white'
                }`
              }}
            >
              <item.icon className="w-4.5 h-4.5 shrink-0" strokeWidth={1.75} />
              {item.label}
            </NavLink>
          ))}
          <NavLink
            to="/profil"
            onClick={closeMobileMenu}
            className={({ isActive }) =>
              `w-full flex items-center gap-3 px-6 py-3 text-sm font-medium transition ${
                isActive ? 'bg-white/15 text-white border-r-4 border-white' : 'text-white/80 hover:bg-white/10 hover:text-white'
              }`
            }
          >
            <UserRound className="w-4.5 h-4.5 shrink-0" strokeWidth={1.75} />
            Mon profil
          </NavLink>
        </nav>

        <button
          onClick={handleLogout}
          className="flex items-center gap-3 px-6 py-4 text-sm font-medium text-white/80 hover:bg-white/10 hover:text-white transition border-t border-white/10 shrink-0"
        >
          <LogOut className="w-4.5 h-4.5" strokeWidth={1.75} />
          Déconnexion
        </button>
      </aside>

      <main className="flex-1 min-w-0 overflow-y-auto pt-14 md:pt-0">
        {/* Barre du haut (ordinateur): cloche de notification + profil avec photo. */}
        <div className="hidden md:flex items-center justify-end gap-4 px-6 py-3 border-b border-forest-100 bg-paper sticky top-0 z-20">
          <NotificationBell scope="patient" onOpen={openNotification} />
          <UserProfileBadge />
        </div>
        {children}
      </main>
    </div>
  )
}

/**
 * Wrapper de routage (layout route): utilise PatientSidebarChrome avec
 * <Outlet/> pour le contenu qui change selon la page visitee.
 */
export default function PatientLayout() {
  return (
    <PatientSidebarChrome>
      <Outlet />
    </PatientSidebarChrome>
  )
}
