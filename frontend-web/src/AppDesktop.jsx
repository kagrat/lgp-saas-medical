import { Routes, Route } from 'react-router-dom'
import ProtectedRoute from './components/ProtectedRoute'
import DesktopLogin from './pages-desktop/DesktopLogin'
import DesktopDoctorDashboard from './pages-desktop/DesktopDoctorDashboard'
import DesktopPharmacistDashboard from './pages-desktop/DesktopPharmacistDashboard'
import DesktopLabTechDashboard from './pages-desktop/DesktopLabTechDashboard'
import DesktopSecretaryDashboard from './pages-desktop/DesktopSecretaryDashboard'
import DesktopSupportChat from './pages-desktop/DesktopSupportChat'
import DesktopHRDashboard from './pages-desktop/DesktopHRDashboard'
import DesktopNurseDashboard from './pages-desktop/DesktopNurseDashboard'
import DesktopAccountantDashboard from './pages-desktop/DesktopAccountantDashboard'
import DesktopReceptionistDashboard from './pages-desktop/DesktopReceptionistDashboard'
import DesktopDepartmentHeadDashboard from './pages-desktop/DesktopDepartmentHeadDashboard'
import DesktopMaintenanceDashboard from './pages-desktop/DesktopMaintenanceDashboard'
import DesktopComingSoonDashboard from './pages-desktop/DesktopComingSoonDashboard'
import EstablishmentAdmin from './pages/EstablishmentAdmin'
import SuperAdminDashboard from './pages/SuperAdminDashboard'
import Profile from './pages/Profile'
import DesktopNavbar from './components/DesktopNavbar'
import OfflineBanner from './components/OfflineBanner'
import { getRole } from './api/client'

// Le Super Admin n'a pas de menu lateral comme les autres roles: sans cette barre
// il n'avait aucun bouton de deconnexion (retour de M. Faustin).
function WithTopBarForSuperAdmin({ children }) {
  return getRole() === 'super_admin' ? <><DesktopNavbar />{children}</> : children
}

/**
 * Point d'entree DEDIE a l'application Desktop.
 *
 * Chaque role du personnel a desormais son propre espace, fonctionnellement
 * teste un par un: Admin etablissement, Super Admin, Medecin, Pharmacien,
 * Technicien laboratoire, Secretariat.
 */
export default function AppDesktop() {
  return (
    <div className="min-h-screen bg-paper">
      <OfflineBanner />
      <Routes>
        <Route path="/desktop.html" element={<DesktopLogin />} />
        <Route path="/" element={<DesktopLogin />} />
        <Route
          path="/admin-etablissement"
          element={<ProtectedRoute allowedRoles={['establishment_admin']}><EstablishmentAdmin /></ProtectedRoute>}
        />
        <Route
          path="/mon-espace-medecin"
          element={<ProtectedRoute allowedRoles={['doctor']}><DesktopDoctorDashboard /></ProtectedRoute>}
        />
        <Route
          path="/mon-espace-pharmacie"
          element={<ProtectedRoute allowedRoles={['pharmacist']}><DesktopPharmacistDashboard /></ProtectedRoute>}
        />
        <Route
          path="/mon-espace-laboratoire"
          element={<ProtectedRoute allowedRoles={['lab_technician']}><DesktopLabTechDashboard /></ProtectedRoute>}
        />
        <Route
          path="/mon-espace-secretariat"
          element={<ProtectedRoute allowedRoles={['secretary']}><DesktopSecretaryDashboard /></ProtectedRoute>}
        />
        {/* NOUVEAU (gestion interne complete, demande M. Faustin) */}
        <Route
          path="/mon-espace-rh"
          element={<ProtectedRoute allowedRoles={['hr_manager']}><DesktopHRDashboard /></ProtectedRoute>}
        />
        <Route
          path="/mon-espace-infirmier"
          element={<ProtectedRoute allowedRoles={['nurse']}><DesktopNurseDashboard /></ProtectedRoute>}
        />
        <Route
          path="/mon-espace-accueil"
          element={<ProtectedRoute allowedRoles={['receptionist']}><DesktopReceptionistDashboard /></ProtectedRoute>}
        />
        <Route
          path="/mon-espace-comptabilite"
          element={<ProtectedRoute allowedRoles={['accountant']}><DesktopAccountantDashboard /></ProtectedRoute>}
        />
        <Route
          path="/mon-espace-chef-service"
          element={<ProtectedRoute allowedRoles={['department_head']}><DesktopDepartmentHeadDashboard /></ProtectedRoute>}
        />
        <Route
          path="/mon-espace-sage-femme"
          element={<ProtectedRoute allowedRoles={['midwife']}><DesktopNurseDashboard /></ProtectedRoute>}
        />
        <Route
          path="/mon-espace-anesthesiste"
          element={<ProtectedRoute allowedRoles={['anesthetist']}><DesktopNurseDashboard /></ProtectedRoute>}
        />
        <Route
          path="/mon-espace-kine"
          element={<ProtectedRoute allowedRoles={['physiotherapist']}><DesktopNurseDashboard /></ProtectedRoute>}
        />
        <Route
          path="/mon-espace-radiologie"
          element={<ProtectedRoute allowedRoles={['radiologist']}><DesktopLabTechDashboard /></ProtectedRoute>}
        />
        <Route
          path="/mon-espace-maintenance"
          element={<ProtectedRoute allowedRoles={['maintenance_agent']}><DesktopMaintenanceDashboard /></ProtectedRoute>}
        />
        <Route
          path="/super-admin"
          element={<ProtectedRoute allowedRoles={['super_admin']}><DesktopNavbar /><SuperAdminDashboard /></ProtectedRoute>}
        />
        <Route
          path="/support"
          element={<ProtectedRoute><WithTopBarForSuperAdmin><DesktopSupportChat /></WithTopBarForSuperAdmin></ProtectedRoute>}
        />
        <Route
          path="/profil"
          element={<ProtectedRoute><Profile /></ProtectedRoute>}
        />
        <Route path="*" element={<DesktopLogin />} />
      </Routes>
    </div>
  )
}
