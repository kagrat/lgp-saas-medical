import DocFormFeedback, { docFormInvalid } from '../components/DocFormFeedback'
import { useEffect, useState } from 'react'
import { BarChart, Stethoscope, Calendar, Pill, Package, FlaskConical, Users, MessageSquare, MessageCircle, Building2, Clock, Clipboard, FileBarChart, Wrench, Receipt, BedDouble, UserCircle, LayoutDashboard, Network, Timer } from 'lucide-react'
import Organigramme from '../components/Organigramme'
import AttendanceManager from '../components/AttendanceManager'
import MonthlyReport from '../components/MonthlyReport'
import api, { getErrorMessage } from '../api/client'
import { SPECIALTIES, DAYS_OF_WEEK } from '../constants'
import StarRating from '../components/StarRating'
import { StatusBadge, RESERVATION_STATUSES, RESERVATION_STATUS_LABELS, RESERVATION_STEPS, STAFF_UPDATABLE_STATUSES, STAFF_ACTIONABLE_STATUSES, nextStaffStatus, staffStatusOptions, isAwaitingPayment } from '../components/OrderStatus'
import { SELECTABLE_DOCUMENT_TYPES, DOCUMENT_TYPE_LABELS } from '../components/DocumentType'
import { LAB_STATUSES, LAB_STATUS_LABELS, LAB_STEPS } from '../components/LabStatus'
import { AppointmentStatusBadge, APPOINTMENT_STATUS_LABELS } from '../components/AppointmentStatusUI'
import ChatWindow from '../components/ChatWindow'
import TeamMembers from '../components/TeamMembers'
import PatientDirectory from '../components/PatientDirectory'
import OpeningHoursManager from '../components/OpeningHoursManager'
import FilterTabs from '../components/FilterTabs'
import StatusStepper from '../components/StatusStepper'
import { LabStatsCards, RegisterTestByStaff } from '../components/LabStaffTools'
import LabCatalogManager from '../components/LabCatalogManager'
import PharmacyStatsCards from '../components/PharmacyStatsCards'
import LabReferralForm from '../components/LabReferralForm'
import DoctorAvailabilityManager from '../components/DoctorAvailabilityManager'
import DoctorReviewsList from '../components/DoctorReviewsList'
import ReservationReviewForm from '../components/ReservationReviewForm'
import GuestOrderPrescriptionPanel from '../components/GuestOrderPrescriptionPanel'
import NotificationBell from '../components/NotificationBell'
import ConsultationHistory, { DocumentIdentity } from '../components/ConsultationHistory'
import UserProfileBadge from '../components/UserProfileBadge'
import ReportsManager from '../components/ReportsManager'
import InvoiceManager from '../components/InvoiceManager'
import InventoryManager from '../components/InventoryManager'
import PharmacyDashboard from '../components/PharmacyDashboard'
import Hospitalizations from '../components/Hospitalizations'
import PharmacyReportsManager from '../components/PharmacyReportsManager'
import RoomsManager from '../components/RoomsManager'
import EstablishmentProfileManager from '../components/EstablishmentProfileManager'
import InternalMessaging from '../components/InternalMessaging'
import EquipmentSuppliersManager from '../components/EquipmentSuppliersManager'
import SidebarLayout from '../components/SidebarLayout'
import PasswordInput from '../components/PasswordInput'

export default function EstablishmentAdmin() {
  const [establishment, setEstablishment] = useState(null)
  const [tab, setTab] = useState('stats')
  const [stats, setStats] = useState(null)
  const [doctors, setDoctors] = useState([])
  const [appointments, setAppointments] = useState([])
  // Par defaut: seulement les RDV a traiter. Un RDV termine quitte cette liste et
  // son dossier vit dans "Patients" (demande de M. Faustin); l'onglet "Terminés" sert d'archive.
  const [appointmentFilter, setAppointmentFilter] = useState('active')
  const [focusPatientId, setFocusPatientId] = useState(null)
  const [notice, setNotice] = useState('')
  const [orders, setOrders] = useState([])
  const [orderFilter, setOrderFilter] = useState('pending')
  const [labTests, setLabTests] = useState([])
  const [labFilter, setLabFilter] = useState('requested')
  const [conversations, setConversations] = useState([])
  const [selectedPatientId, setSelectedPatientId] = useState(null)
  const [selectedPatientName, setSelectedPatientName] = useState(null)
  const [error, setError] = useState('')
  const [expandedDoctorId, setExpandedDoctorId] = useState(null)
  const [updatingOrderId, setUpdatingOrderId] = useState(null)
  const [expandedOrderId, setExpandedOrderId] = useState(null)
  // Sous-onglet d'Inventaire a ouvrir (utilise par les rectangles du tableau de bord pharmacie).
  const [inventoryEntry, setInventoryEntry] = useState('produits')
  const [orderHistory, setOrderHistory] = useState({})
  const [orderUpdateForm, setOrderUpdateForm] = useState({})
  const [completingId, setCompletingId] = useState(null)
  const [arrivingId, setArrivingId] = useState(null)
  const [cancellingId, setCancellingId] = useState(null)
  const [reschedulingId, setReschedulingId] = useState(null)
  const [rescheduleDate, setRescheduleDate] = useState('')
  const [rescheduleSlots, setRescheduleSlots] = useState(null)
  const [loadingRescheduleSlots, setLoadingRescheduleSlots] = useState(false)
  const [expandedAppointmentId, setExpandedAppointmentId] = useState(null)
  // CORRIGE (meme fonctionnalite deja construite cote medecin, jamais
  // portee ici - un patient teste via un compte Admin d'etablissement ne
  // voyait donc que l'ancien formulaire simple, jamais les onglets
  // riches. Meme mecanisme exact que DesktopDoctorDashboard.jsx).
  const [dossierPatientId, setDossierPatientId] = useState(null)
  const [dossierDetail, setDossierDetail] = useState(null)
  const [dossierTab, setDossierTab] = useState('consultation')
  const [dossierConversation, setDossierConversation] = useState(null)
  const [dossierConversationContent, setDossierConversationContent] = useState('')
  const [dossierSendingMessage, setDossierSendingMessage] = useState(false)
  const [docForm, setDocForm] = useState({ document_type: 'consultation_note', title: '', content: '' })
  const [savingDoc, setSavingDoc] = useState(false)
  const [docError, setDocError] = useState('')
  const [docMessage, setDocMessage] = useState('')
  const [labUpdateForm, setLabUpdateForm] = useState({})
  const [updatingLabId, setUpdatingLabId] = useState(null)

  const [newDoctor, setNewDoctor] = useState({
    email: '', password: '', full_name: '', phone: '', specialty: SPECIALTIES[0], consultation_price: '',
  })

  useEffect(() => {
    loadEstablishment()
  }, [])

  useEffect(() => {
    if (establishment) loadAll()
  }, [establishment])

  useEffect(() => {
    if (tab === 'messages') loadConversations()
  }, [tab])

  async function loadEstablishment() {
    try {
      const { data } = await api.get('/establishments/me')
      setEstablishment(data)
      // NOUVEAU (demande M. Faustin): ouvrir directement sur l'onglet
      // operationnel pertinent selon le type d'etablissement, plutot que
      // sur les statistiques par defaut.
      if (data.type === 'pharmacie') setTab('dashboard')
      else if (data.type === 'laboratoire') setTab('analyses')
      else setTab('appointments')
    } catch (err) {
      setError(getErrorMessage(err, "Impossible de charger les informations de l'établissement."))
    }
  }

  async function loadConversations() {
    try {
      const { data } = await api.get('/messages/establishment/patients')
      setConversations(data)
      if (data.length > 0 && !selectedPatientId) {
        setSelectedPatientId(data[0].patient_id)
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Impossible de charger les conversations.'))
    }
  }

  async function toggleOrderHistory(reservationId) {
    if (expandedOrderId === reservationId) {
      setExpandedOrderId(null)
      return
    }
    setExpandedOrderId(reservationId)
    if (!orderHistory[reservationId]) {
      try {
        const { data } = await api.get(`/pharmacy/reservations/${reservationId}/history`)
        setOrderHistory((h) => ({ ...h, [reservationId]: data }))
      } catch (err) {
        setError("Impossible de charger le suivi de cette commande.")
      }
    }
  }

  // NOUVEAU (demande explicite de M. Faustin: depuis le raccourci du
  // tableau de bord, cliquer sur une commande doit directement l'ouvrir,
  // prete a traiter, dans l'onglet Commandes/Inventaire correspondant).
  // NOUVEAU (demande explicite de M. Faustin: la grille du tableau de bord
  // de la pharmacie doit etre cliquable) - chaque rectangle mene a ce
  // qu'il compte.
  function navigateFromDashboard(target) {
    setError('')
    if (target === 'pending_orders' || target === 'deliveries') {
      setOrderFilter(target === 'pending_orders' ? 'pending' : 'out_for_delivery')
      setExpandedOrderId(null)
      setTab('orders')
    } else if (target === 'stock_alerts') {
      setInventoryEntry('consultation')
      setTab('pharmacy')
    } else if (target === 'revenue') {
      setTab('reports')
    }
  }

  function openOrderFromDashboard(orderId) {
    setTab('orders')
    setOrderFilter('all')
    setExpandedOrderId(orderId)
    if (!orderHistory[orderId]) {
      api.get(`/pharmacy/reservations/${orderId}/history`)
        .then(({ data }) => setOrderHistory((h) => ({ ...h, [orderId]: data })))
        .catch(() => setError("Impossible de charger le suivi de cette commande."))
    }
  }

  async function loadAll() {
    try {
      const isLab = establishment.type === 'laboratoire'
      const isPharmacy = establishment.type === 'pharmacie'
      const calls = [api.get('/dashboard/establishment')]

      // CORRIGE: avant, tout etablissement non-laboratoire appelait aussi
      // /pharmacy/* - casse depuis que ces routes sont reservees au type
      // pharmacie cote serveur (403 "action non disponible pour ce type
      // d'etablissement" pour un hopital/clinique). Le chargement des
      // donnees doit suivre exactement la meme repartition par type que
      // les onglets ci-dessous (isLab / isPharmacy / hopital-clinique).
      if (isLab) {
        calls.push(api.get('/lab/tests/establishment'))
      } else if (isPharmacy) {
        // CORRIGE (audit complet: code mort trouve et nettoye) - le
        // stock etait charge ici avant, mais InventoryManager charge
        // desormais ses propres donnees independamment.
        calls.push(api.get('/pharmacy/reservations/establishment'))
      } else {
        calls.push(api.get('/doctors/establishment'), api.get('/appointments/establishment'))
      }

      const results = await Promise.all(calls)
      setStats(results[0].data)

      if (isLab) {
        setLabTests(results[1].data)
        const initialLabForms = {}
        results[1].data.forEach((t) => {
          initialLabForms[t.id] = { status: t.status, results_text: t.results_text || '', lab_technician_note: t.lab_technician_note || '' }
        })
        setLabUpdateForm(initialLabForms)
      } else if (isPharmacy) {
        setOrders(results[1].data)
        const initialOrderForms = {}
        results[1].data.forEach((o) => {
          // Meme correctif que DesktopPharmacistDashboard.jsx: eviter que
          // le select memorise un statut ('confirmed') absent de ses
          // propres options.
          const defaultTargetStatus = nextStaffStatus(o.status, o.delivery_mode, o.is_paid)
          initialOrderForms[o.id] = { status: defaultTargetStatus, note: o.pharmacist_note || '', estimated_ready_at: '' }
        })
        setOrderUpdateForm(initialOrderForms)
      } else {
        setDoctors(results[1].data)
        setAppointments(results[2].data)
      }
    } catch (err) {
      setError(getErrorMessage(err, "Impossible de charger le tableau de bord. Vérifie que tu es bien connecté en tant qu'admin établissement."))
    }
  }

  async function handleAddDoctor(e) {
    e.preventDefault()
    setError('')
    try {
      await api.post('/doctors', { ...newDoctor, consultation_price: Number(newDoctor.consultation_price) })
      setNewDoctor({ email: '', password: '', full_name: '', phone: '', specialty: SPECIALTIES[0], consultation_price: '' })
      await loadAll()
    } catch (err) {
      setError(getErrorMessage(err, "Impossible d'ajouter ce médecin."))
    }
  }

  function updateOrderForm(reservationId, field, value) {
    setOrderUpdateForm((forms) => ({ ...forms, [reservationId]: { ...forms[reservationId], [field]: value } }))
  }

  async function submitOrderUpdate(reservationId) {
    setUpdatingOrderId(reservationId)
    setError('')
    try {
      const form = orderUpdateForm[reservationId]
      await api.patch(`/pharmacy/reservations/${reservationId}/status`, {
        status: form.status,
        note: form.note || null,
        estimated_ready_at: form.estimated_ready_at ? new Date(form.estimated_ready_at).toISOString() : null,
      })
      await loadAll()
    } catch (err) {
      setError(getErrorMessage(err, "Impossible de mettre à jour cette commande."))
    } finally {
      setUpdatingOrderId(null)
    }
  }

  async function markCompleted(appointmentId) {
    setCompletingId(appointmentId)
    setError('')
    try {
      const finished = appointments.find((a) => a.id === appointmentId)
      await api.post(`/appointments/${appointmentId}/complete`)
      await loadAll()
      // Le dossier quitte la liste des RDV et s'ouvre dans "Patients".
      setExpandedAppointmentId(null)
      setDossierPatientId(null)
      setDossierDetail(null)
      if (finished && showPatientsTab) {
        setFocusPatientId(finished.patient_id)
        setNotice(`Consultation terminée : le dossier de ${finished.patient_name} est maintenant dans « Patients ».`)
        setTab('patients')
      }
    } catch (err) {
      setError(getErrorMessage(err, "Impossible de marquer ce rendez-vous comme terminé."))
    } finally {
      setCompletingId(null)
    }
  }

  async function markArrived(appointmentId) {
    setArrivingId(appointmentId)
    setError('')
    try {
      await api.post(`/appointments/${appointmentId}/arrive`)
      await loadAll()
    } catch (err) {
      setError(getErrorMessage(err, "Impossible de marquer ce rendez-vous comme arrivé."))
    } finally {
      setArrivingId(null)
    }
  }

  async function cancelAppointment(appointmentId) {
    setCancellingId(appointmentId)
    setError('')
    try {
      await api.post(`/appointments/${appointmentId}/cancel`)
      await loadAll()
    } catch (err) {
      setError(getErrorMessage(err, "Impossible d'annuler ce rendez-vous."))
    } finally {
      setCancellingId(null)
    }
  }

  function toggleReschedule(appointmentId) {
    setReschedulingId(reschedulingId === appointmentId ? null : appointmentId)
    setRescheduleDate('')
    setRescheduleSlots(null)
  }

  async function checkRescheduleSlots(doctorId, e) {
    if (e) e.preventDefault()
    if (!rescheduleDate || !doctorId) return
    setLoadingRescheduleSlots(true)
    setError('')
    try {
      const { data } = await api.get('/appointments/available-slots', {
        params: { doctor_id: doctorId, target_date: rescheduleDate },
      })
      setRescheduleSlots(data.slots)
    } catch (err) {
      setError(getErrorMessage(err, 'Impossible de charger les créneaux libres.'))
    } finally {
      setLoadingRescheduleSlots(false)
    }
  }

  // CORRIGE (demande explicite de M. Faustin, deja appliquee cote
  // medecin: le report se faisait par une saisie de date/heure a
  // l'aveugle, sans jamais verifier qu'un creneau soit reellement libre
  // - remplace par le choix parmi les creneaux reels du medecin).
  async function submitReschedule(appointmentId, newDateTime) {
    setError('')
    try {
      await api.patch(`/appointments/${appointmentId}/reschedule`, {
        new_scheduled_at: newDateTime,
      })
      setReschedulingId(null)
      setRescheduleSlots(null)
      await loadAll()
    } catch (err) {
      setError(getErrorMessage(err, 'Impossible de reporter ce rendez-vous.'))
    }
  }

  // Clic sur une notification de la cloche: ouvre directement le rendez-vous / le dossier.
  function handleNotificationOpen(n) {
    setError('')
    setNotice('')
    const target = n.appointment_id ? appointments.find((a) => a.id === n.appointment_id) : null
    if (target && target.status !== 'completed') {
      setTab('appointments')
      setAppointmentFilter('active')
      setExpandedAppointmentId(target.id)
      setDossierPatientId(null)
      setDossierDetail(null)
      setTimeout(() => document.getElementById(`rdv-${target.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 150)
    } else if (n.patient_id && showPatientsTab) {
      setFocusPatientId(null)
      setTimeout(() => { setFocusPatientId(n.patient_id); setTab('patients') }, 0)
    } else if (showPatientsTab) {
      setTab('appointments')
    }
  }

  async function toggleAppointmentExpand(appointment) {
    const opening = expandedAppointmentId !== appointment.id
    setExpandedAppointmentId(opening ? appointment.id : null)
    setDocMessage('')
    setDocForm({ document_type: 'consultation_note', title: '', content: '' })
    if (opening && appointment.status === 'completed') {
      openFullDossier(appointment.patient_id, true)
    } else {
      setDossierPatientId(null)
      setDossierDetail(null)
    }
  }

  async function submitDocument(appointmentId) {
    setSavingDoc(true)
    setDocMessage('')
    setDocError('')
    setError('')
    try {
      await api.post('/health-records', {
        appointment_id: appointmentId,
        document_type: docForm.document_type,
        title: docForm.title,
        content: docForm.content,
      })
      setDocMessage('Ajoute au dossier de santé du patient.')
      setDocForm({ document_type: 'consultation_note', title: '', content: '' })
    } catch (err) {
      setDocError(getErrorMessage(err, "Impossible d'ajouter ce document au dossier."))
    } finally {
      setSavingDoc(false)
    }
  }

  async function openFullDossier(patientId, forceOpen) {
    if (!forceOpen && dossierPatientId === patientId) {
      setDossierPatientId(null)
      setDossierDetail(null)
      return
    }
    setDossierPatientId(patientId)
    setDossierDetail(null)
    setDossierTab('consultation')
    setDossierConversation(null)
    try {
      const { data } = await api.get(`/doctors/me/patients/${patientId}`)
      setDossierDetail(data)
    } catch (err) {
      setError(getErrorMessage(err, 'Impossible de charger le dossier complet.'))
    }
  }

  async function loadDossierConversation() {
    try {
      const { data } = await api.get(`/messages/establishment/conversation/${dossierPatientId}`)
      setDossierConversation(data)
    } catch (err) {
      setDossierConversation([])
    }
  }

  async function sendDossierMessage(e) {
    e.preventDefault()
    if (!dossierConversationContent.trim()) return
    setDossierSendingMessage(true)
    try {
      await api.post(`/messages/establishment/conversation/${dossierPatientId}`, { content: dossierConversationContent })
      setDossierConversationContent('')
      await loadDossierConversation()
    } catch (err) {
      setError(getErrorMessage(err, "Impossible d'envoyer ce message."))
    } finally {
      setDossierSendingMessage(false)
    }
  }

  function updateLabForm(testId, field, value) {
    setLabUpdateForm((forms) => ({ ...forms, [testId]: { ...forms[testId], [field]: value } }))
  }

  async function submitLabUpdate(testId) {
    setUpdatingLabId(testId)
    setError('')
    try {
      const form = labUpdateForm[testId]
      await api.patch(`/lab/tests/${testId}/status`, {
        status: form.status,
        results_text: form.results_text || null,
        lab_technician_note: form.lab_technician_note || null,
      })
      await loadAll()
    } catch (err) {
      setError(getErrorMessage(err, "Impossible de mettre à jour cette analyse."))
    } finally {
      setUpdatingLabId(null)
    }
  }

  if (!establishment) {
    return (
      <div className="max-w-5xl mx-auto px-6 py-14">
        {error ? <p className="text-clay-600">{error}</p> : <p className="text-forest-700">Chargement...</p>}
      </div>
    )
  }

  const isLab = establishment.type === 'laboratoire'
  const isPharmacy = establishment.type === 'pharmacie'

  const baseTabs = isLab
    ? [
        { id: 'analyses', label: 'Analyses', icon: FlaskConical },
      ]
    : isPharmacy
    ? [
        // CORRIGE (M. Faustin ne voyait pas "Tableau de bord" en tant
        // qu'admin d'etablissement - il n'existait que pour le compte
        // Pharmacien dedie, jamais ajoute ici. Meme composant reutilise).
        { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
        { id: 'pharmacy', label: isPharmacy ? 'Inventaire' : 'Pharmacie', icon: Pill },
        { id: 'orders', label: 'Commandes', icon: Package, badge: orders.filter((o) => o.status === 'pending').length },
      ]
    : [
        // Pharmacie/Commandes retires ici (demande M. Faustin): un hopital
        // ou une clinique n'a pas de metier pharmacie a gerer depuis son
        // propre tableau de bord - reserve au type d'etablissement pharmacie
        // ci-dessus. Cote serveur, les endpoints /pharmacy/* correspondants
        // sont desormais aussi bloques pour ce type (voir pharmacy.py).
        { id: 'doctors', label: 'Médecins', icon: Stethoscope },
        { id: 'appointments', label: 'Rendez-vous', icon: Calendar },
        // NOUVEAU (demande explicite de M. Faustin: "l'hospitalisation
        // doit etre disponible pour l'ETS" - le backend l'autorisait
        // deja pour ESTABLISHMENT_ADMIN, jamais expose cote interface).
        { id: 'hospitalizations', label: 'Hospitalisations', icon: BedDouble },
      ]
  // NOUVEAU (demande explicite de M. Faustin): l'ancien onglet "Services"
  // melangeait 4 choses distinctes - prestations facturables, chambres,
  // departements et stock general. Decision precise de M. Faustin: retirer
  // seulement les prestations facturables (aucun usage clair identifie),
  // garder les chambres (essentielles pour l'admission) sous un nom clair
  // "Chambres et Lits", et deplacer le stock general vers l'onglet
  // "Equipement" (qui l'utilisait deja pour les commandes fournisseurs).
  // Les chambres ne concernent que l'hopital/clinique - une pharmacie ou
  // un laboratoire n'admet pas de patient.
  const extraTabs = isLab
    ? [{ id: 'catalog', label: 'Catalogue', icon: Clipboard }]
    : isPharmacy
    ? []
    : [{ id: 'rooms', label: 'Chambres et lits', icon: BedDouble }]
  // Onglet Patients reserve aux hopitaux/cliniques: une pharmacie ou un
  // laboratoire n'a pas de dossier de consultation a afficher - seuls des
  // rendez-vous medicaux justifient cet annuaire (meme regle appliquee
  // cote serveur dans patients.py::establishment_patient_directory).
  const showPatientsTab = !isPharmacy && !isLab
  const tabs = [
    ...baseTabs,
    ...(showPatientsTab ? [{ id: 'patients', label: 'Patients', icon: Users }] : []),
    { id: 'messages', label: 'Messages', icon: MessageSquare },
    // NOUVEAU (demande explicite de M. Faustin: retirer la messagerie
    // interne du menu pharmacie specifiquement).
    ...(isPharmacy ? [] : [{ id: 'internal-messages', label: 'Messagerie interne', icon: MessageCircle }]),
    { id: 'team', label: 'Équipe', icon: Building2 },
    { id: 'hours', label: 'Horaires', icon: Clock },
    { id: 'organigramme', label: 'Organigramme', icon: Network },
    { id: 'attendance', label: 'Pointage', icon: Timer },
    ...extraTabs,
    // NOUVEAU (reporting avance): disponible pour TOUS les types
    // d'etablissement, la facturation et le journal d'audit n'ayant aucune
    // restriction de type cote serveur (une pharmacie facture aussi).
    // NOUVEAU (demande M. Faustin: brancher les fonctionnalites deja
    // construites cote serveur): l'admin d'etablissement a toujours eu le
    // droit de gerer la facturation (meme regle que le comptable), mais
    // n'avait aucune interface pour le faire avant ce correctif.
    { id: 'billing', label: 'Facturation', icon: Receipt },
    { id: 'reports', label: 'Rapports', icon: FileBarChart },
    // NOUVEAU (equipement + fournisseurs, dernier chantier du cahier des
    // charges): CORRIGE (demande explicite de M. Faustin: "faut enlever
    // la partie equipement" pour le portail Hopital) - desormais
    // reserve au laboratoire uniquement (equipements de labo, toujours
    // pertinents), retire pour hopital/clinique ET pharmacie.
    ...(isLab ? [{ id: 'equipment', label: 'Équipement', icon: Wrench }] : []),
    // NOUVEAU (demande M. Faustin): Statistiques desormais en toute
    // derniere position du menu, plus en tete - l'onglet operationnel
    // (rendez-vous/commandes/analyses) doit primer visuellement.
    { id: 'stats', label: 'Statistiques', icon: BarChart },
    // CORRIGE (demande explicite de M. Faustin: "le fait que profil soit
    // en haut de la liste n'est pas bon, il faut l'envoyer tout en bas")
    // - Profil deplace de la premiere a la toute derniere position.
    { id: 'profile', label: 'Profil', icon: UserCircle },
  ]

  const selectedConversation = conversations.find((c) => c.patient_id === selectedPatientId)
    || (selectedPatientId && selectedPatientName ? { patient_id: selectedPatientId, patient_name: selectedPatientName } : null)

  const appointmentFilterOptions = [
    { value: 'active', label: 'À traiter' },
    { value: 'confirmed', label: 'Confirmés' },
    { value: 'arrived', label: 'Arrivés' },
    { value: 'completed', label: 'Terminés' },
    { value: 'cancelled', label: 'Annulés' },
    { value: 'all', label: 'Tous' },
  ]
  const filteredAppointments = appointmentFilter === 'all'
    ? appointments
    : appointmentFilter === 'active'
      ? appointments.filter((a) => a.status === 'confirmed' || a.status === 'arrived')
      : appointments.filter((a) => a.status === appointmentFilter)

  const orderFilterOptions = [{ value: 'all', label: 'Tous' }, ...RESERVATION_STATUSES.map((s) => ({ value: s, label: RESERVATION_STATUS_LABELS[s] }))]
  const filteredOrders = orderFilter === 'all' ? orders : orders.filter((o) => o.status === orderFilter)
  const orderCounts = RESERVATION_STATUSES.reduce((acc, s) => {
    acc[s] = orders.filter((o) => o.status === s).length
    return acc
  }, { all: orders.length })

  const labFilterOptions = [{ value: 'all', label: 'Tous' }, ...LAB_STATUSES.map((s) => ({ value: s, label: LAB_STATUS_LABELS[s] }))]
  const filteredLabTests = labFilter === 'all' ? labTests : labTests.filter((t) => t.status === labFilter)

  return (
    <SidebarLayout
      portalLabel={isLab ? 'Portail Laboratoire' : isPharmacy ? 'Portail Pharmacie' : 'Portail Hôpital / Clinique'}
      title={establishment.name}
      logoUrl={establishment.logo_url}
      subtitle={isLab ? 'Gestion des demandes d\'analyses.' : isPharmacy ? 'Gestion de l\'inventaire et des commandes de ta pharmacie.' : 'Gestion des médecins, rendez-vous et pharmacie de ton établissement.'}
      tabs={tabs}
      activeTab={tab}
      onTabChange={(id) => { setTab(id); setError(''); setNotice(''); setInventoryEntry('produits'); if (id !== 'patients') setFocusPatientId(null) }}
      accentColor={isLab ? 'bg-secondary-900' : isPharmacy ? 'bg-success-700' : 'bg-primary-500'}
      headerRight={<div className="flex items-center gap-4"><NotificationBell onOpen={handleNotificationOpen} /><UserProfileBadge /></div>}
    >
      {error && <p className="text-clay-600 mb-6">{error}</p>}

      {tab === 'stats' && isPharmacy && <PharmacyStatsCards />}

      {tab === 'stats' && !isLab && !isPharmacy && stats && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard label="RDV totaux" value={stats.total_appointments} />
          <StatCard label="RDV ce mois" value={stats.appointments_this_month} trendPct={stats.appointments_trend_pct} />
          <StatCard label="Médecins actifs" value={stats.total_doctors} />
          <StatCard label="Alertes de stock" value={stats.low_stock_items} highlight={stats.low_stock_items > 0} />
        </div>
      )}

      {tab === 'doctors' && !isLab && !isPharmacy && (
        <div>
          <form onSubmit={handleAddDoctor} className="grid sm:grid-cols-2 gap-3 bg-white border border-forest-100 rounded-xl p-5 mb-6">
            <input required placeholder="Nom complet" value={newDoctor.full_name}
              onChange={(e) => setNewDoctor({ ...newDoctor, full_name: e.target.value })}
              className="rounded-lg border border-forest-100 px-3 py-2" />
            <input required type="email" placeholder="E-mail" value={newDoctor.email}
              onChange={(e) => setNewDoctor({ ...newDoctor, email: e.target.value })}
              className="rounded-lg border border-forest-100 px-3 py-2" />
            <input placeholder="Téléphone (ex: +229 ...)" value={newDoctor.phone}
              onChange={(e) => setNewDoctor({ ...newDoctor, phone: e.target.value })}
              className="rounded-lg border border-forest-100 px-3 py-2" />
            <PasswordInput required  placeholder="Mot de passe temporaire" value={newDoctor.password}
              onChange={(e) => setNewDoctor({ ...newDoctor, password: e.target.value })}
              className="rounded-lg border border-forest-100 px-3 py-2" />
            <select required value={newDoctor.specialty} onChange={(e) => setNewDoctor({ ...newDoctor, specialty: e.target.value })}
              className="rounded-lg border border-forest-100 px-3 py-2 bg-white">
              {SPECIALTIES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <input required type="number" placeholder="Prix consultation (FCFA)" value={newDoctor.consultation_price}
              onChange={(e) => setNewDoctor({ ...newDoctor, consultation_price: e.target.value })}
              className="rounded-lg border border-forest-100 px-3 py-2" />
            <button type="submit" className="sm:col-span-2 rounded-full bg-[var(--portal-accent)] text-white py-2.5 font-medium hover:brightness-90 transition">
              Ajouter ce médecin
            </button>
          </form>

          <div className="space-y-2">
            {doctors.map((d) => (
              <div key={d.id} className="rounded-xl border border-forest-100 bg-white p-4">
                <div className="flex justify-between items-center">
                  <div>
                    <p className="text-forest-900 font-medium">{d.full_name}</p>
                    <p className="text-sm text-forest-700">
                      {d.specialty} - {d.consultation_price.toLocaleString('fr-FR')} FCFA
                      {d.phone && ` - ${d.phone}`}
                    </p>
                    <StarRating rating={d.average_rating} reviewCount={d.review_count} />
                  </div>
                  <button
                    onClick={() => setExpandedDoctorId(expandedDoctorId === d.id ? null : d.id)}
                    className="text-sm rounded-full border border-forest-300 px-4 py-1.5 hover:bg-forest-50 transition"
                  >
                    {expandedDoctorId === d.id ? 'Fermer' : 'Gérer les disponibilités'}
                  </button>
                </div>
                {expandedDoctorId === d.id && (
                  <div>
                    <DoctorAvailabilityManager doctorId={d.id} />
                    {/* NOUVEAU (demande explicite de M. Faustin): l'admin
                        d'etablissement ne voyait avant que la note
                        moyenne (etoiles) - jamais les avis ecrits eux-memes. */}
                    <div className="mt-4 pt-4 border-t border-forest-100">
                      <p className="text-sm font-medium text-forest-900 mb-3">Avis des patients</p>
                      <DoctorReviewsList doctorId={d.id} />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'appointments' && !isLab && !isPharmacy && (
        <div>
          <FilterTabs options={appointmentFilterOptions} active={appointmentFilter} onChange={setAppointmentFilter} />

          {/* CORRIGE (bug reel confirme par capture: la liste n'affichait
              AUCUNE information - ni patient, ni dossier, ni medecin,
              juste la date). Ajoute aussi le medecin aupres de qui le
              RDV est pris (plusieurs medecins dans un meme
              etablissement) - et le meme accordeon "Ouvrir" que partout
              ailleurs dans le systeme (un seul detail ouvert a la fois). */}
          <div className="hidden sm:grid sm:grid-cols-[1.3fr_1fr_1fr_0.8fr_1.2fr_auto_auto] gap-3 px-4 py-2 text-xs font-medium text-forest-700 uppercase tracking-wide">
            <span>Nom du patient</span>
            <span>N° de dossier</span>
            <span>Date</span>
            <span>Heure</span>
            <span>Médecin</span>
            <span>Statut</span>
            <span>Action</span>
          </div>

          <div className="space-y-2">
            {filteredAppointments.length === 0 && <p className="text-forest-700 px-4">Aucun rendez-vous dans cette catégorie.</p>}
            {filteredAppointments.map((a) => (
              <div key={a.id} id={`rdv-${a.id}`} className="rounded-xl border border-forest-100 bg-white p-4">
                <div className="grid sm:grid-cols-[1.3fr_1fr_1fr_0.8fr_1.2fr_auto_auto] gap-3 items-center">
                  <span className="text-forest-900 font-medium">{a.patient_name}</span>
                  <span className="text-sm text-forest-700">{a.dossier_number || '—'}</span>
                  <span className="text-sm text-forest-700">{new Date(a.scheduled_at).toLocaleDateString('fr-FR')}</span>
                  <span className="text-sm text-forest-700">{new Date(a.scheduled_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
                  <span className="text-sm text-forest-700">{a.doctor_name || '—'}</span>
                  <AppointmentStatusBadge status={a.status} />
                  <button
                    onClick={() => toggleAppointmentExpand(a)}
                    className="text-sm rounded-full bg-[var(--portal-accent)] text-white px-5 py-1.5 hover:brightness-90 transition justify-self-start sm:justify-self-end"
                  >
                    {expandedAppointmentId === a.id ? 'Fermer' : 'Ouvrir'}
                  </button>
                </div>

                {expandedAppointmentId === a.id && (
                  <div className="mt-3 pt-3 border-t border-forest-100 space-y-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      {a.status === 'confirmed' && (
                        <button
                          onClick={() => markArrived(a.id)}
                          disabled={arrivingId === a.id}
                          className="text-sm rounded-full border border-forest-300 px-4 py-1.5 hover:bg-forest-50 transition disabled:opacity-50"
                        >
                          {arrivingId === a.id ? '...' : 'Marquer arrivé'}
                        </button>
                      )}
                      {(a.status === 'confirmed' || a.status === 'arrived') && (
                        <button
                          onClick={() => markCompleted(a.id)}
                          disabled={completingId === a.id}
                          className="text-sm rounded-full bg-[var(--portal-accent)] text-white px-4 py-1.5 hover:brightness-90 transition disabled:opacity-50"
                        >
                          {completingId === a.id ? 'Mise à jour...' : 'Marquer terminé'}
                        </button>
                      )}
                      {a.status === 'confirmed' && (
                        <button
                          onClick={() => toggleReschedule(a.id)}
                          className="text-sm rounded-full border border-forest-300 px-4 py-1.5 hover:bg-forest-50 transition"
                        >
                          Reporter
                        </button>
                      )}
                      {(a.status === 'confirmed' || a.status === 'arrived') && (
                        <button
                          onClick={() => cancelAppointment(a.id)}
                          disabled={cancellingId === a.id}
                          className="text-sm rounded-full border border-transparent text-clay-600 px-4 py-1.5 hover:bg-clay-500/10 transition disabled:opacity-50"
                        >
                          {cancellingId === a.id ? '...' : 'Annuler'}
                        </button>
                      )}
                    </div>

                    {/* CORRIGE (meme mecanisme que cote medecin: report
                        parmi de vrais creneaux libres du medecin choisi,
                        plus jamais une date/heure saisie a l'aveugle). */}
                    {reschedulingId === a.id && (
                      <div className="pt-3 border-t border-forest-100">
                        <div className="flex items-end gap-2 mb-3">
                          <div>
                            <label className="block text-xs text-forest-700 mb-1">Nouvelle date</label>
                            <input type="date" required value={rescheduleDate} min={new Date().toISOString().slice(0, 10)}
                              onChange={(e) => setRescheduleDate(e.target.value)}
                              className="rounded-lg border border-forest-100 px-3 py-1.5 text-sm" />
                          </div>
                          <button onClick={(e) => checkRescheduleSlots(a.doctor_id, e)} disabled={loadingRescheduleSlots}
                            className="rounded-full border border-forest-300 px-4 py-1.5 text-sm hover:bg-forest-50 transition disabled:opacity-50">
                            {loadingRescheduleSlots ? '...' : 'Voir les créneaux libres'}
                          </button>
                        </div>
                        {rescheduleSlots && (
                          rescheduleSlots.length === 0 ? (
                            <p className="text-sm text-forest-700">Aucun créneau libre à cette date.</p>
                          ) : (
                            <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                              {rescheduleSlots.map((slot, idx) => (
                                <button key={idx} onClick={() => submitReschedule(a.id, slot.slot_start)}
                                  className="rounded-lg border border-forest-100 bg-white py-2 text-sm font-medium text-forest-900 hover:border-primary-500 hover:bg-primary-50 transition">
                                  {new Date(slot.slot_start).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                                </button>
                              ))}
                            </div>
                          )
                        )}
                      </div>
                    )}

                    {dossierPatientId === a.patient_id && (
                      <div className="mt-3 rounded-xl border border-forest-300 bg-white overflow-hidden">
                        {dossierDetail === null ? (
                          <p className="text-sm text-forest-700 p-5">Chargement...</p>
                        ) : (
                          <div>
                            <div className="flex gap-1 px-5 border-b border-forest-100">
                              {[
                                { id: 'consultation', label: 'Consultation' },
                                { id: 'historique', label: 'Historique' },
                                { id: 'documents', label: 'Documents' },
                                { id: 'messages', label: 'Messages' },
                              ].map((t) => (
                                <button
                                  key={t.id}
                                  onClick={() => { setDossierTab(t.id); if (t.id === 'messages' && dossierConversation === null) loadDossierConversation() }}
                                  className={`px-4 py-3 text-sm font-medium border-b-2 -mb-px transition ${dossierTab === t.id ? 'border-secondary-500 text-forest-900' : 'border-transparent text-forest-700 hover:text-forest-900'}`}
                                >
                                  {t.label}
                                </button>
                              ))}
                            </div>
                            <div className="p-5">
                              {dossierTab === 'consultation' && (
                                <div>
                                  <p className="text-sm font-medium text-forest-900 mb-2">Éléments cliniques</p>
                                  {dossierDetail.clinical_flags.length === 0 ? (
                                    <p className="text-sm text-forest-700 mb-4">Aucun élément clinique renseigné.</p>
                                  ) : (
                                    <div className="flex flex-wrap gap-2 mb-4">
                                      {dossierDetail.clinical_flags.map((f) => (
                                        <span key={f.id} className="text-xs px-3 py-1 rounded-full bg-forest-50 text-forest-900">{f.label}</span>
                                      ))}
                                    </div>
                                  )}
                                  <p className="text-xs text-forest-500">Pour ajouter une note ou une ordonnance, utilise "Ajouter au dossier" ci-dessous.</p>
                                </div>
                              )}
                              {dossierTab === 'historique' && (
                                <div>
                                  <p className="text-sm font-medium text-forest-900 mb-2">Consultations passées</p>
                                  <ConsultationHistory appointments={dossierDetail.appointments} />
                                </div>
                              )}
                              {dossierTab === 'documents' && (
                                <div>
                                  <p className="text-sm font-medium text-forest-900 mb-2">Documents du dossier</p>
                                  {dossierDetail.documents.length === 0 && <p className="text-sm text-forest-700">Aucun document pour le moment.</p>}
                                  <div className="space-y-2">
                                    {dossierDetail.documents.map((d) => (
                                      <div key={d.id} className="bg-forest-50 rounded-lg p-3">
                                        <p className="text-sm font-medium text-forest-900">{d.title}</p>
                                        <DocumentIdentity doc={d} />
                                        <p className="text-sm text-forest-700 whitespace-pre-wrap">{d.content}</p>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                              {dossierTab === 'messages' && (
                                <div>
                                  {dossierConversation === null ? (
                                    <p className="text-sm text-forest-700">Chargement...</p>
                                  ) : (
                                    <div className="rounded-xl border border-forest-100 bg-white flex flex-col h-[320px]">
                                      <div className="flex-1 overflow-y-auto p-4 space-y-2">
                                        {dossierConversation.length === 0 && <p className="text-sm text-forest-700">Aucun message pour le moment.</p>}
                                        {dossierConversation.map((m) => (
                                          <div key={m.id} className={`max-w-[75%] rounded-2xl px-3 py-2 text-sm ${m.sender_role === 'patient' ? 'bg-forest-50 text-forest-900' : 'bg-[var(--portal-accent)] text-white ml-auto'}`}>
                                            {m.content}
                                          </div>
                                        ))}
                                      </div>
                                      <form onSubmit={sendDossierMessage} className="p-3 border-t border-forest-100 flex gap-2">
                                        <input value={dossierConversationContent} onChange={(e) => setDossierConversationContent(e.target.value)}
                                          placeholder="Écrire au patient..."
                                          className="flex-1 rounded-full border border-forest-100 px-4 py-2 text-sm" />
                                        <button type="submit" disabled={dossierSendingMessage || !dossierConversationContent.trim()}
                                          className="rounded-full bg-[var(--portal-accent)] text-white px-5 py-2 text-sm font-medium hover:brightness-90 transition disabled:opacity-50">
                                          Envoyer
                                        </button>
                                      </form>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {a.status === 'completed' && (
                      <div className="pt-3 border-t border-forest-100">
                        {docMessage && <p className="text-forest-900 bg-forest-50 border border-forest-300 rounded-xl p-3 mb-3 text-sm">{docMessage}</p>}
                        <div className="grid sm:grid-cols-2 gap-3 mb-3">
                          <select
                            value={docForm.document_type}
                            onChange={(e) => setDocForm({ ...docForm, document_type: e.target.value })}
                            className="rounded-lg border border-forest-100 px-3 py-2 text-sm bg-white"
                          >
                            {SELECTABLE_DOCUMENT_TYPES.map((t) => <option key={t} value={t}>{DOCUMENT_TYPE_LABELS[t]}</option>)}
                          </select>
                          <input
                            placeholder="Titre (ex: Ordonnance du 21 mai)"
                            value={docForm.title}
                            onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
                            className="rounded-lg border border-forest-100 px-3 py-2 text-sm"
                          />
                        </div>
                        <textarea
                          placeholder="Contenu (traitement prescrit, résultat, observations...)"
                          value={docForm.content}
                          onChange={(e) => setDocForm({ ...docForm, content: e.target.value })}
                          rows={3}
                          className="w-full rounded-lg border border-forest-100 px-3 py-2 text-sm mb-3"
                        />
                        <button
                          onClick={() => submitDocument(a.id)}
                          disabled={savingDoc || docFormInvalid(docForm.title, docForm.content)}
                          className="rounded-full bg-[var(--portal-accent)] text-white px-5 py-1.5 text-sm font-semibold hover:brightness-90 transition disabled:opacity-50"
                        >
                          {savingDoc ? 'Ajout...' : 'Ajouter au dossier du patient'}
                        </button>
                        <DocFormFeedback title={docForm.title} content={docForm.content} error={docError} />

                        <LabReferralForm appointmentId={a.id} onDone={() => {}} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'dashboard' && isPharmacy && <PharmacyDashboard onSelectOrder={openOrderFromDashboard} onNavigate={navigateFromDashboard} />}

      {tab === 'hospitalizations' && !isLab && !isPharmacy && <Hospitalizations />}

      {tab === 'pharmacy' && !isLab && <InventoryManager initialSubTab={inventoryEntry} />}

      {tab === 'orders' && !isLab && (
        <div>
          <FilterTabs options={orderFilterOptions} active={orderFilter} onChange={setOrderFilter} counts={orderCounts} />

          {/* CORRIGE (demande explicite de M. Faustin: cet ecran - compte
              Admin d'etablissement - utilisait encore l'ancienne
              presentation, toutes les commandes affichant leurs details
              simultanement, sans bouton "Voir" ni comportement accordeon.
              Remplace par exactement la meme structure que le tableau de
              bord Pharmacien dedie, pour une coherence totale entre les
              deux comptes: ligne d'entete + liste compacte + un SEUL
              detail ouvert a la fois. */}
          <div className="hidden sm:grid sm:grid-cols-[1fr_1fr_1fr_1fr_auto] gap-3 px-4 py-2 text-xs font-medium text-forest-700 uppercase tracking-wide">
            <span>N° commande</span>
            <span>Patient</span>
            <span>Date</span>
            <span>Statut</span>
            <span>Action</span>
          </div>

          <div className="space-y-2">
            {filteredOrders.length === 0 && <p className="text-forest-700 px-4">Aucune commande dans cette catégorie.</p>}
            {filteredOrders.map((o) => (
              <div key={o.id} className="rounded-xl border border-forest-100 bg-white p-4">
                <div className="grid sm:grid-cols-[1fr_1fr_1fr_1fr_auto] gap-3 items-center">
                  <span className="text-sm text-forest-900 font-medium">{o.order_number}</span>
                  <span className="text-sm text-forest-900">{o.patient_name}</span>
                  <span className="text-sm text-forest-700">{new Date(o.created_at).toLocaleDateString('fr-FR')}</span>
                  <StatusBadge status={o.status} />
                  <button onClick={() => toggleOrderHistory(o.id)}
                    className="text-sm rounded-full border border-forest-300 px-4 py-1.5 hover:bg-forest-50 transition justify-self-start sm:justify-self-end">
                    {expandedOrderId === o.id ? 'Fermer' : 'Voir'}
                  </button>
                </div>

                {expandedOrderId === o.id && (
                  <div className="mt-4 pt-4 border-t border-forest-100">
                    <div className="grid sm:grid-cols-2 gap-2 mb-4 text-sm">
                      <p><span className="text-forest-700">N° commande:</span> <span className="text-forest-900 font-medium">{o.order_number}</span></p>
                      <p><span className="text-forest-700">Reçue le:</span> <span className="text-forest-900 font-medium">{new Date(o.created_at).toLocaleString('fr-FR')}</span></p>
                      <p><span className="text-forest-700">Patient:</span> <span className="text-forest-900 font-medium">{o.patient_name}</span></p>
                      <p><span className="text-forest-700">Téléphone:</span> <span className="text-forest-900 font-medium">{o.patient_phone || 'Non renseigné'}</span></p>
                    </div>
                    {o.prescription_document_id && (
                      <span className="inline-block text-xs px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 font-medium mb-3">
                        Issue d'une ordonnance
                      </span>
                    )}
                    {!o.is_guest_order && o.patient_id && (
                      <button
                        onClick={() => { setSelectedPatientId(o.patient_id); setSelectedPatientName(o.patient_name); setTab('messages') }}
                        className="inline-flex items-center gap-2 text-sm rounded-full border border-forest-300 px-4 py-1.5 mb-3 hover:bg-forest-50 transition"
                      >
                        <MessageSquare className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                        Écrire au client
                      </button>
                    )}
                    {(o.is_guest_order || o.guest_prescription_image) && (
                      <GuestOrderPrescriptionPanel reservation={o} onItemAdded={loadAll} />
                    )}

                    <div className="space-y-1 mb-3">
                      {o.items.map((item) => (
                        <p key={item.id} className="text-forest-900 font-medium text-sm">
                          {item.quantity}x {item.medication_name} <span className="text-xs text-forest-700 font-normal">({item.medication_reference})</span>
                        </p>
                      ))}
                    </div>
                    <p className="text-sm text-forest-700 mb-3">
                      {o.delivery_mode === 'delivery' ? 'Livraison' : 'Retrait sur place'}
                    </p>

                    {o.status !== 'delivered' && <StatusStepper steps={RESERVATION_STEPS} currentValue={o.status} labels={RESERVATION_STATUS_LABELS} />}

                    {o.status === 'pending' && <ReservationReviewForm reservation={o} onDone={loadAll} />}

                    {o.status === 'awaiting_confirmation' && (
                      <div className="mt-3 pt-3 border-t border-forest-100">
                        <p className="text-sm text-amber-600 font-medium">En attente de la confirmation du patient</p>
                        {o.items.map((item) => (
                          <p key={item.id} className="text-sm text-forest-700">
                            {item.medication_name}: {item.confirmed_quantity} x {item.confirmed_unit_price?.toLocaleString('fr-FR')} FCFA
                          </p>
                        ))}
                        {o.total_amount !== null && o.total_amount !== undefined && (
                          <p className="text-sm text-forest-900 font-medium mt-1">Total: {o.total_amount.toLocaleString('fr-FR')} FCFA</p>
                        )}
                      </div>
                    )}

                    {isAwaitingPayment(o.status, o.delivery_mode, o.is_paid) && (
                      <p className="mt-3 text-sm text-amber-600 font-medium">
                        En attente du paiement du client : la commande passera automatiquement à « Prête » dès qu'il aura payé.
                      </p>
                    )}

                    {STAFF_ACTIONABLE_STATUSES.includes(o.status) && (
                      <div className="mt-3 pt-3 border-t border-forest-100 flex flex-wrap gap-2 items-end">
                        <div>
                          <label className="block text-xs text-forest-700 mb-1">Nouveau statut</label>
                          <select
                            value={orderUpdateForm[o.id]?.status ?? ''}
                            onChange={(e) => updateOrderForm(o.id, 'status', e.target.value)}
                            className="rounded-lg border border-forest-100 px-3 py-1.5 text-sm bg-white"
                          >
                            {!orderUpdateForm[o.id]?.status && <option value="">Choisir…</option>}
                            {staffStatusOptions(o.status, o.delivery_mode, o.is_paid).map((s) => <option key={s} value={s}>{RESERVATION_STATUS_LABELS[s]}</option>)}
                          </select>
                          {orderUpdateForm[o.id]?.status && orderUpdateForm[o.id].status === nextStaffStatus(o.status, o.delivery_mode, o.is_paid) && (
                            <p className="text-xs text-forest-700 mt-1">Étape suivante pré-sélectionnée.</p>
                          )}
                        </div>
                        <div>
                          <label className="block text-xs text-forest-700 mb-1">Prêt estimé (optionnel)</label>
                          <input type="datetime-local"
                            value={orderUpdateForm[o.id]?.estimated_ready_at || ''}
                            onChange={(e) => updateOrderForm(o.id, 'estimated_ready_at', e.target.value)}
                            className="rounded-lg border border-forest-100 px-3 py-1.5 text-sm" />
                        </div>
                        <div className="flex-1 min-w-[200px]">
                          <label className="block text-xs text-forest-700 mb-1">Note pour le patient (optionnel)</label>
                          <input type="text"
                            value={orderUpdateForm[o.id]?.note || ''}
                            onChange={(e) => updateOrderForm(o.id, 'note', e.target.value)}
                            placeholder="Ex: en rupture temporaire, disponible demain"
                            className="w-full rounded-lg border border-forest-100 px-3 py-1.5 text-sm" />
                        </div>
                        <button
                          onClick={() => submitOrderUpdate(o.id)}
                          disabled={updatingOrderId === o.id || !orderUpdateForm[o.id]?.status}
                          className="rounded-full bg-[var(--portal-accent)] text-white px-5 py-1.5 text-sm font-medium hover:brightness-90 transition disabled:opacity-50"
                        >
                          {updatingOrderId === o.id ? 'Mise à jour...' : 'Mettre à jour'}
                        </button>
                      </div>
                    )}

                    {o.status === 'delivered' && orderHistory[o.id] && (
                      <div className="space-y-2">
                        {orderHistory[o.id].map((h) => (
                          <div key={h.id} className="flex items-center gap-3 text-sm">
                            <StatusBadge status={h.status} />
                            <span className="text-forest-700">{new Date(h.created_at).toLocaleString('fr-FR')}</span>
                            {h.note && <span className="text-forest-700 italic">- {h.note}</span>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* CORRIGE (bug reel signale): les statistiques du laboratoire
          etaient rendues a l'interieur de l'onglet "Analyses" au lieu de
          leur propre onglet "Statistiques" (qui restait vide) - oubli lors
          du deplacement de "Statistiques" en derniere position du menu. */}
      {tab === 'stats' && isLab && <LabStatsCards />}

      {tab === 'analyses' && isLab && (
        <div>
          <RegisterTestByStaff onRegistered={loadAll} />
          <FilterTabs options={labFilterOptions} active={labFilter} onChange={setLabFilter} />
          <div className="space-y-3">
            {filteredLabTests.length === 0 && <p className="text-forest-700">Aucune analyse dans cette catégorie.</p>}
            {filteredLabTests.map((t) => (
              <div key={t.id} className={`rounded-xl border p-4 ${t.priority === 'urgent' ? 'border-clay-500 bg-clay-500/5' : 'border-forest-100 bg-white'}`}>
                <div className="mb-3">
                  <p className="text-forest-900 font-medium">
                    {t.test_name}
                    {t.priority === 'urgent' && (
                      <span className="ml-2 text-xs px-2 py-0.5 rounded-full bg-clay-600 text-white font-semibold">URGENT</span>
                    )}
                  </p>
                  {t.referred_by_establishment_name && (
                    <p className="text-xs text-amber-600">
                      Orientée par {t.referred_by_doctor_name || 'un médecin'} - {t.referred_by_establishment_name}
                    </p>
                  )}
                  {t.sample_type && <p className="text-sm text-forest-700">Prélèvement: {t.sample_type}</p>}
                  {t.sample_collected_at && (
                    <p className="text-xs text-forest-700 mb-3">Prélevé le {new Date(t.sample_collected_at).toLocaleString('fr-FR')}</p>
                  )}
                  <StatusStepper steps={LAB_STEPS} currentValue={t.status} labels={LAB_STATUS_LABELS} />
                </div>
                <div className="grid sm:grid-cols-2 gap-2 mb-2 mt-3">
                  <select
                    value={labUpdateForm[t.id]?.status || t.status}
                    onChange={(e) => updateLabForm(t.id, 'status', e.target.value)}
                    className="rounded-lg border border-forest-100 px-3 py-1.5 text-sm bg-white"
                  >
                    {LAB_STATUSES.map((s) => <option key={s} value={s}>{LAB_STATUS_LABELS[s]}</option>)}
                  </select>
                  <input
                    placeholder="Note (optionnel)"
                    value={labUpdateForm[t.id]?.lab_technician_note || ''}
                    onChange={(e) => updateLabForm(t.id, 'lab_technician_note', e.target.value)}
                    className="rounded-lg border border-forest-100 px-3 py-1.5 text-sm"
                  />
                </div>
                <textarea
                  placeholder="Résultats (à remplir quand l'analyse est validée)"
                  value={labUpdateForm[t.id]?.results_text || ''}
                  onChange={(e) => updateLabForm(t.id, 'results_text', e.target.value)}
                  rows={2}
                  className="w-full rounded-lg border border-forest-100 px-3 py-2 text-sm mb-2"
                />
                <button
                  onClick={() => submitLabUpdate(t.id)}
                  disabled={updatingLabId === t.id}
                  className="rounded-full bg-[var(--portal-accent)] text-white px-5 py-1.5 text-sm font-medium hover:brightness-90 transition disabled:opacity-50"
                >
                  {updatingLabId === t.id ? 'Mise à jour...' : 'Mettre à jour'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'patients' && (
        <>
          {notice && <p className="mb-4 rounded-lg bg-forest-50 border border-forest-100 text-forest-900 text-sm px-4 py-3" role="status">{notice}</p>}
          <PatientDirectory initialPatientId={focusPatientId} />
        </>
      )}

      {tab === 'messages' && (
        <div>
          {/* Regle de confidentialite (decision de M. Faustin). Pharmacie/labo:
              le "guichet" est la conversation avec l'etablissement lui-meme. */}
          <p className="text-xs text-forest-700 mb-3">
            {(isPharmacy || isLab)
              ? "Ces conversations sont celles de ton établissement avec ses patients : seul le personnel de cet établissement peut les lire."
              : "Tes conversations avec les patients sont privées : seuls toi et le patient peuvent les lire. Les conversations entre un patient et un médecin ne te sont pas accessibles."}
          </p>
          {conversations.length === 0 ? (
            <p className="text-forest-700">Aucune conversation pour le moment.</p>
          ) : (
            <div className="grid sm:grid-cols-3 gap-4">
              <div className="space-y-2">
                {conversations.map((c) => (
                  <button
                    key={c.patient_id}
                    onClick={() => setSelectedPatientId(c.patient_id)}
                    className={`w-full text-left rounded-xl border p-3 transition ${
                      selectedPatientId === c.patient_id
                        ? 'border-forest-700 bg-forest-50'
                        : 'border-forest-100 bg-white hover:bg-forest-50'
                    }`}
                  >
                    <p className="text-forest-900 font-medium text-sm">{c.patient_name}</p>
                    {c.last_message && <p className="text-xs text-forest-700 truncate">{c.last_message}</p>}
                  </button>
                ))}
              </div>
              <div className="sm:col-span-2">
                {selectedConversation && (
                  <ChatWindow
                    key={selectedConversation.patient_id}
                    fetchUrl={`/messages/establishment/conversation/${selectedConversation.patient_id}`}
                    sendUrl={`/messages/establishment/conversation/${selectedConversation.patient_id}`}
                    currentSenderRole="staff"
                    title={selectedConversation.patient_name}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'internal-messages' && !isPharmacy && <InternalMessaging />}

      {tab === 'profile' && (
        <EstablishmentProfileManager establishment={establishment} onUpdated={(updated) => setEstablishment(updated)} />
      )}

      {tab === 'team' && <TeamMembers />}

      {tab === 'hours' && <OpeningHoursManager />}

      {tab === 'rooms' && <RoomsManager />}


      {tab === 'catalog' && isLab && <LabCatalogManager />}

      {tab === 'billing' && <InvoiceManager />}

      {tab === 'organigramme' && <Organigramme />}
      {tab === 'attendance' && <AttendanceManager />}
      {tab === 'reports' && (
        <div className="space-y-10">
          <MonthlyReport />
          {isPharmacy ? <PharmacyReportsManager /> : <ReportsManager />}
        </div>
      )}

      {tab === 'equipment' && isLab && <EquipmentSuppliersManager />}
    </SidebarLayout>
  )
}

function StatCard({ label, value, highlight, trendPct }) {
  return (
    <div className={`rounded-xl border p-5 ${highlight ? 'border-clay-500 bg-clay-500/5' : 'border-forest-100 bg-white'}`}>
      <p className="text-sm text-forest-700 mb-1">{label}</p>
      <div className="flex items-baseline gap-2">
        <p className={`font-display text-3xl font-semibold ${highlight ? 'text-clay-600' : 'text-forest-900'}`}>{value}</p>
        {trendPct !== null && trendPct !== undefined && (
          <span className={`text-xs font-medium ${trendPct >= 0 ? 'text-forest-500' : 'text-clay-600'}`}>
            {trendPct >= 0 ? '+' : ''}{trendPct}%
          </span>
        )}
      </div>
    </div>
  )
}
