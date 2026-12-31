// Ecritures autorisees hors ligne. Une ecriture hors de cette liste n'est JAMAIS mise en file d'attente
// (elle echoue avec un message clair): on ne rejoue pas a l'aveugle des operations non prevues.
const id = '[0-9a-zA-Z-]+'
const nowIso = () => new Date().toISOString()

export const WRITE_RULES = [
  { re: new RegExp(`^POST /patients/walk-in$`), label: (b) => `Nouveau patient : ${b?.full_name || ''}`.trim() },
  { re: new RegExp(`^POST /appointments/book-for-patient$`), label: () => 'Rendez-vous pour un patient' },
  { re: new RegExp(`^POST /appointments/${id}/arrive$`), label: () => "Arrivée d'un patient" },
  { re: new RegExp(`^POST /appointments/${id}/cancel$`), label: () => 'Annulation de rendez-vous' },
  { re: new RegExp(`^POST /appointments/${id}/complete$`), label: () => 'Fin de consultation' },
  { re: new RegExp(`^POST /appointments/${id}/vitals$`), label: () => 'Constantes (consultation)' },
  { re: new RegExp(`^POST /admissions/${id}/vitals$`), label: () => 'Constantes (hospitalisation)' },
  { re: new RegExp(`^POST /admissions/${id}/nursing-note$`), label: () => 'Note de soins' },
  { re: new RegExp(`^POST /admissions/${id}/progress-note$`), label: () => 'Note de tournée' },
  { re: new RegExp(`^POST /admissions/${id}/medications$`), label: () => 'Médicament administré' },
  { re: new RegExp(`^POST /health-records$`), label: (b) => `Dossier patient : ${b?.title || 'document'}` },
  { re: new RegExp(`^POST /pharmacy/reservations$`), label: () => 'Réservation / vente pharmacie' },
  { re: new RegExp(`^POST /pharmacy/reservations/${id}/items$`), label: () => 'Ligne de vente pharmacie' },
  { re: new RegExp(`^POST /pharmacy/reservations/${id}/confirm$`), label: () => 'Confirmation de commande' },
  { re: new RegExp(`^POST /pharmacy/reservations/${id}/pay$`), label: () => 'Paiement de commande' },
  { re: new RegExp(`^POST /pharmacy/reservations/${id}/mark-received$`), label: () => 'Commande remise au client' },
  { re: new RegExp(`^POST /pharmacy/stock/batches$`), label: () => 'Entrée de stock (lot)' },
  { re: new RegExp(`^POST /billing/invoices$`), label: () => 'Nouvelle facture' },
  { re: new RegExp(`^POST /billing/invoices/${id}/payments$`), label: () => 'Encaissement' },
  {
    re: new RegExp(`^POST /hr/attendance/clock-in$`), label: () => 'Prise de poste',
    synthetic: () => ({ id: 'offline', clock_in: nowIso(), clock_out: null, offline: true }),
  },
  {
    re: new RegExp(`^POST /hr/attendance/clock-out$`), label: () => 'Fin de poste',
    synthetic: () => ({ id: 'offline', clock_out: nowIso(), offline: true }),
  },
]

export function matchWrite(method, url) {
  const path = String(url || '').split('?')[0]
  return WRITE_RULES.find((r) => r.re.test(`${method.toUpperCase()} ${path}`)) || null
}

// Lectures chargees a l'avance (en ligne) pour que l'ecran fonctionne meme si le reseau coupe.
export const PREFETCH = {
  pharmacist: ['/pharmacy/stock', '/pharmacy/stock/batches', '/pharmacy/reservations/establishment', '/pharmacy/stats'],
  receptionist: ['/patients/establishment', '/appointments/establishment', '/doctors/establishment'],
  secretary: ['/patients/establishment', '/appointments/establishment', '/doctors/establishment'],
  doctor: ['/doctors/me', '/doctors/me/patients', '/appointments/mine', '/appointments/establishment'],
  nurse: ['/admissions/establishment', '/appointments/establishment'],
  midwife: ['/admissions/establishment', '/appointments/establishment'],
  anesthetist: ['/admissions/establishment'],
  physiotherapist: ['/admissions/establishment'],
  department_head: ['/admissions/establishment'],
  establishment_admin: ['/patients/establishment', '/appointments/establishment', '/doctors/establishment',
    '/admissions/establishment', '/pharmacy/stock', '/pharmacy/reservations/establishment'],
  accountant: ['/billing/invoices/establishment', '/billing/summary'],
  lab_technician: ['/lab/tests/establishment'],
  radiologist: ['/lab/tests/establishment'],
}

// Detail charge pour chaque element des listes ci-dessus (limite) : {liste -> gabarit du detail}
export const PREFETCH_DETAILS = {
  '/doctors/me/patients': { template: (row) => `/doctors/me/patients/${row.id ?? row.patient_id}`, max: 40 },
  '/admissions/establishment': { template: (row) => `/admissions/${row.id}`, max: 40 },
}
