import { Routes, Route, Outlet } from 'react-router-dom'
import Navbar from './components/Navbar'
import ProtectedRoute from './components/ProtectedRoute'
import { getRole } from './api/client'
import PatientLayout from './components/PatientLayout'
import Home from './pages/Home'
import Login from './pages/Login'
import ResetPassword from './pages/ResetPassword'
import Register from './pages/Register'
import Care from './pages/Care'
import PatientSearch from './pages/PatientSearch'
import Consultation from './pages/Consultation'
import PatientHome from './pages/PatientHome'
import PatientAppointments from './pages/PatientAppointments'
import PatientRecords from './pages/PatientRecords'
import PatientPharmacyOrders from './pages/PatientPharmacyOrders'
import PatientPrescriptions from './pages/PatientPrescriptions'
import PatientLabResults from './pages/PatientLabResults'
import MyInvoices from './pages/MyInvoices'
import Pharmacy from './pages/Pharmacy'
import Laboratory from './pages/Laboratory'
import PatientMessages from './pages/PatientMessages'
import PatientHistory from './pages/PatientHistory'
import Profile from './pages/Profile'
import DoctorProfile from './pages/DoctorProfile'
import EstablishmentAdmin from './pages/EstablishmentAdmin'
import SuperAdminDashboard from './pages/SuperAdminDashboard'
import SupportChat from './pages/SupportChat'

/**
 * NOUVEAU (refonte visuelle SpeedSante+): les pages publiques/partagees
 * gardent la barre de navigation classique en haut. Le portail patient
 * authentifie utilise desormais son propre menu lateral (PatientLayout) -
 * voir plus bas, un groupe de routes distinct, sans cette barre du haut.
 */
function PublicShell() {
  return (
    <div className="min-h-screen bg-paper">
      <Navbar />
      <Outlet />
    </div>
  )
}

/**
 * La pharmacie est ouverte a TOUS (commande avec ordonnance sans compte, demande
 * explicite de M. Faustin): un patient connecte la voit dans son portail (menu
 * lateral), un visiteur sans compte dans l'habillage public. Avant, la page
 * etait reservee aux patients connectes: le bouton "commander sans compte"
 * etait donc inatteignable pour les personnes auxquelles il etait destine.
 */
function PharmacyLayout() {
  return getRole() === 'patient' ? <PatientLayout /> : <PublicShell />
}

export default function App() {
  return (
    <Routes>
      <Route element={<PublicShell />}>
        <Route path="/" element={<Home />} />
        <Route path="/connexion" element={<Login />} />
        <Route path="/reinitialiser-mot-de-passe" element={<ResetPassword />} />
        <Route path="/inscription" element={<Register />} />
        <Route path="/soins" element={<Care />} />
        <Route path="/rechercher" element={<PatientSearch />} />
        <Route path="/medecin/:doctorId" element={<DoctorProfile />} />
        <Route
          path="/super-admin"
          element={<ProtectedRoute allowedRoles={['super_admin']}><SuperAdminDashboard /></ProtectedRoute>}
        />
        <Route path="/support" element={<ProtectedRoute><SupportChat /></ProtectedRoute>} />
      </Route>

      {/* NOUVEAU: /profil est desormais autonome (pas de shell impose ici) -
          Profile.jsx choisit lui-meme son habillage selon le role (menu
          lateral pour un patient, barre classique pour les autres),
          corrigeant l'incoherence ou un patient perdait temporairement
          son menu lateral en visitant cette page partagee. */}
      <Route element={<PharmacyLayout />}>
        <Route path="/pharmacie" element={<Pharmacy />} />
      </Route>

      <Route path="/profil" element={<ProtectedRoute><Profile /></ProtectedRoute>} />

      {/* EstablishmentAdmin a deja son propre menu lateral integre (voir
          SidebarLayout dans le composant) - pas de barre supplementaire ici. */}
      <Route
        path="/admin-etablissement"
        element={<ProtectedRoute allowedRoles={['establishment_admin']}><EstablishmentAdmin /></ProtectedRoute>}
      />

      {/* Portail patient: menu lateral fixe, conforme aux maquettes de
          reference - remplace la barre du haut pour toutes ces pages. */}
      <Route element={<ProtectedRoute allowedRoles={['patient']}><PatientLayout /></ProtectedRoute>}>
        <Route path="/espace-patient" element={<PatientHome />} />
        <Route path="/mes-rendez-vous" element={<PatientAppointments />} />
        <Route path="/mon-dossier" element={<PatientRecords />} />
        <Route path="/mon-historique" element={<PatientHistory />} />
        <Route path="/mes-commandes-pharmacie" element={<PatientPharmacyOrders />} />
        <Route path="/mes-ordonnances" element={<PatientPrescriptions />} />
        <Route path="/mes-analyses" element={<PatientLabResults />} />
        <Route path="/mes-factures" element={<MyInvoices />} />
        <Route path="/consultation" element={<Consultation />} />
        <Route path="/laboratoire" element={<Laboratory />} />
        <Route path="/messages" element={<PatientMessages />} />
      </Route>
    </Routes>
  )
}
