import { useState } from 'react'
import { BedDouble, CalendarCheck, Clock, MessageCircle, MessageSquare, Network, Wrench } from 'lucide-react'
import Hospitalizations from '../components/Hospitalizations'
import LeaveReview from '../components/LeaveReview'
import MySchedule from '../components/MySchedule'
import Organigramme from '../components/Organigramme'
import EquipmentIssueReport from '../components/EquipmentIssueReport'
import InternalMessaging from '../components/InternalMessaging'
import PatientMessaging from '../components/PatientMessaging'
import SidebarLayout from '../components/SidebarLayout'
import NotificationBell from '../components/NotificationBell'
import UserProfileBadge from '../components/UserProfileBadge'

/** Espace du chef de service: patients hospitalises de SON service, conges de son equipe, organigramme. */
export default function DesktopDepartmentHeadDashboard() {
  const [tab, setTab] = useState('patients')
  const tabs = [
    { id: 'patients', label: 'Patients du service', icon: BedDouble },
    { id: 'leaves', label: 'Congés à valider', icon: CalendarCheck },
    { id: 'schedule', label: 'Mon planning', icon: Clock },
    { id: 'organigramme', label: 'Organigramme', icon: Network },
    { id: 'panne', label: 'Signaler une panne', icon: Wrench },
    { id: 'messages', label: 'Messages', icon: MessageSquare },
    { id: 'internal-messages', label: 'Messagerie interne', icon: MessageCircle },
  ]
  return (
    <SidebarLayout
      portalLabel="Portail Chef de service" title="Espace chef de service"
      subtitle="Supervise les patients hospitalisés de ton service et valide les congés de ton équipe."
      tabs={tabs} activeTab={tab} onTabChange={setTab} accentColor="bg-primary-500"
      headerRight={<div className="flex items-center gap-4"><NotificationBell /><UserProfileBadge /></div>}
    >
      {tab === 'patients' && <Hospitalizations />}
      {tab === 'leaves' && <LeaveReview />}
      {tab === 'schedule' && <MySchedule />}
      {tab === 'organigramme' && <Organigramme />}
      {tab === 'panne' && <EquipmentIssueReport />}
      {tab === 'messages' && <PatientMessaging />}
      {tab === 'internal-messages' && <InternalMessaging />}
    </SidebarLayout>
  )
}
