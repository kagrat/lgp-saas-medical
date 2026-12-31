import { useEffect, useState } from 'react'
import { Users, CalendarClock, Clock, MessageCircle, MessageSquare, Network, Timer, FileBarChart } from 'lucide-react'
import Organigramme from '../components/Organigramme'
import AttendanceManager from '../components/AttendanceManager'
import MonthlyReport from '../components/MonthlyReport'
import api, { getErrorMessage } from '../api/client'
import TeamMembers from '../components/TeamMembers'
import SchedulingManager from '../components/SchedulingManager'
import MySchedule from '../components/MySchedule'
import SidebarLayout from '../components/SidebarLayout'
import InternalMessaging from '../components/InternalMessaging'
import PatientMessaging from '../components/PatientMessaging'
import NotificationBell from '../components/NotificationBell'
import UserProfileBadge from '../components/UserProfileBadge'

/**
 * NOUVEAU (gestion interne complete, demande M. Faustin): espace du
 * responsable RH. Reutilise TeamMembers.jsx (gestion du personnel et des
 * departements) - le Responsable RH a desormais les memes permissions que
 * l'admin d'etablissement sur ces deux points cote serveur.
 */
export default function DesktopHRDashboard() {
  const [establishment, setEstablishment] = useState(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('team')

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get('/establishments/me')
        setEstablishment(data)
      } catch (err) {
        setError(getErrorMessage(err, "Impossible de charger les informations de l'établissement."))
      }
    })()
  }, [])

  const tabs = [
    { id: 'team', label: 'Équipe', icon: Users },
    { id: 'scheduling', label: 'Planning & Congés', icon: CalendarClock },
    { id: 'attendance', label: 'Pointage', icon: Timer },
    { id: 'organigramme', label: 'Organigramme', icon: Network },
    { id: 'report', label: 'Rapport mensuel', icon: FileBarChart },
    { id: 'my-schedule', label: 'Mon planning', icon: Clock },
    { id: 'messages', label: 'Messages', icon: MessageSquare },
    { id: 'internal-messages', label: 'Messagerie interne', icon: MessageCircle },
  ]

  return (
    <SidebarLayout
      portalLabel="Portail Ressources Humaines"
      title={establishment ? establishment.name : 'Gestion du personnel'}
      subtitle="Gère les départements, les membres de l'équipe, leur dossier employé, le planning et les congés."
      tabs={tabs}
      activeTab={tab}
      onTabChange={(id) => { setTab(id); setError('') }}
      accentColor="bg-primary-500"
      headerRight={<div className="flex items-center gap-4"><NotificationBell /><UserProfileBadge /></div>}
    >
      {error && <p className="text-clay-600 mb-6">{error}</p>}

      {tab === 'team' && <TeamMembers />}
      {tab === 'scheduling' && <SchedulingManager />}
      {tab === 'attendance' && <AttendanceManager />}
      {tab === 'organigramme' && <Organigramme />}
      {tab === 'report' && <MonthlyReport />}
      {tab === 'my-schedule' && <MySchedule />}

      {tab === 'messages' && <PatientMessaging />}

      {tab === 'internal-messages' && <InternalMessaging />}
    </SidebarLayout>
  )
}
