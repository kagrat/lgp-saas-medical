import { useState } from 'react'
import { Wrench, Clock, MessageCircle, Network } from 'lucide-react'
import MaintenanceBoard from '../components/MaintenanceBoard'
import MySchedule from '../components/MySchedule'
import Organigramme from '../components/Organigramme'
import InternalMessaging from '../components/InternalMessaging'
import SidebarLayout from '../components/SidebarLayout'
import NotificationBell from '../components/NotificationBell'
import UserProfileBadge from '../components/UserProfileBadge'

/** Espace de l'agent de maintenance: etat du parc, interventions, alertes de pannes (cloche). */
export default function DesktopMaintenanceDashboard() {
  const [tab, setTab] = useState('equipment')
  const tabs = [
    { id: 'equipment', label: 'Équipements', icon: Wrench },
    { id: 'schedule', label: 'Mon planning', icon: Clock },
    { id: 'organigramme', label: 'Organigramme', icon: Network },
    { id: 'internal-messages', label: 'Messagerie interne', icon: MessageCircle },
  ]
  return (
    <SidebarLayout
      portalLabel="Portail Maintenance" title="Espace maintenance"
      subtitle="Suis l'état des équipements, enregistre les interventions et traite les pannes signalées."
      tabs={tabs} activeTab={tab} onTabChange={setTab} accentColor="bg-primary-500"
      headerRight={<div className="flex items-center gap-4"><NotificationBell /><UserProfileBadge /></div>}
    >
      {tab === 'equipment' && <MaintenanceBoard />}
      {tab === 'schedule' && <MySchedule />}
      {tab === 'organigramme' && <Organigramme />}
      {tab === 'internal-messages' && <InternalMessaging />}
    </SidebarLayout>
  )
}
