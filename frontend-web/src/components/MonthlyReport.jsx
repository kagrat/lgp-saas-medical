import { useEffect, useState } from 'react'
import jsPDF from 'jspdf'
import api, { getErrorMessage } from '../api/client'

const STATUS_FR = {
  confirmed: 'Confirmés', completed: 'Terminés', cancelled: 'Annulés', no_show: 'Absents', arrived: 'Arrivés',
  pending: 'En attente', preparing: 'En préparation', ready: 'Prêtes', delivered: 'Livrées',
  out_for_delivery: 'En livraison', awaiting_confirmation: 'À confirmer', requested: 'Demandées',
  sample_collected: 'Prélevés', in_progress: 'En cours',
}
const METHOD_FR = { cash: 'Espèces', mobile_money: 'Mobile Money', card: 'Carte' }
const money = (n) => `${Math.round(n || 0).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} FCFA`
const pairs = (obj, map) => Object.entries(obj || {}).map(([k, v]) => [map[k] || k, v])

/** Rapport mensuel complet (cahier des charges, Module 6): apercu + export PDF et Excel. */
export default function MonthlyReport() {
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function load() {
    setLoading(true); setError('')
    try { setReport((await api.get('/reports/monthly', { params: { year, month } })).data) }
    catch (err) { setError(getErrorMessage(err, 'Impossible de générer le rapport.')); setReport(null) }
    finally { setLoading(false) }
  }
  useEffect(() => { load() }, [year, month]) // eslint-disable-line react-hooks/exhaustive-deps

  async function downloadExcel() {
    setError('')
    try {
      const res = await api.get('/reports/monthly.xlsx', { params: { year, month }, responseType: 'blob' })
      const url = window.URL.createObjectURL(new Blob([res.data]))
      const a = document.createElement('a')
      a.href = url; a.download = `rapport-${year}-${String(month).padStart(2, '0')}.xlsx`
      document.body.appendChild(a); a.click(); a.remove(); window.URL.revokeObjectURL(url)
    } catch (err) { setError(getErrorMessage(err, "Impossible d'exporter en Excel.")) }
  }

  function downloadPdf() {
    if (!report) return
    const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
    const mx = 20
    let y = 22
    const ensure = (h) => { if (y + h > 280) { pdf.addPage(); y = 22 } }
    const title = (t) => { ensure(14); y += 4; pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12); pdf.setTextColor(31, 111, 92); pdf.text(t, mx, y); y += 6; pdf.setTextColor(30, 30, 30) }
    const row = (a, b) => { ensure(6); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10); pdf.text(String(a), mx + 2, y); pdf.text(String(b), 190, y, { align: 'right' }); y += 5.5 }

    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(16); pdf.setTextColor(20, 40, 30)
    pdf.text(`Rapport mensuel - ${report.period.label}`, mx, y); y += 7
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10); pdf.setTextColor(100, 100, 100)
    pdf.text(report.establishment, mx, y); y += 3

    const a = report.appointments, b = report.billing
    title('Rendez-vous')
    row('Total', a.total); row('Patients distincts', a.distinct_patients)
    pairs(a.by_status, STATUS_FR).forEach(([k, v]) => row(`  ${k}`, v))
    a.per_doctor.forEach((d) => row(`  ${d.doctor}`, `${d.completed}/${d.total} terminés`))
    title('Facturation')
    row('Factures émises', b.invoices_count); row('Montant facturé', money(b.invoiced))
    row('Encaissé dans le mois', money(b.collected_in_month)); row('Reste à encaisser (factures du mois)', money(b.outstanding))
    pairs(b.by_payment_method, METHOD_FR).forEach(([k, v]) => row(`  ${k}`, money(v)))
    title('Pharmacie')
    row('Réservations', report.pharmacy.reservations_total)
    pairs(report.pharmacy.by_status, STATUS_FR).forEach(([k, v]) => row(`  ${k}`, v))
    title('Laboratoire')
    row('Analyses', report.laboratory.tests_total)
    pairs(report.laboratory.by_status, STATUS_FR).forEach(([k, v]) => row(`  ${k}`, v))
    title('Hospitalisations')
    row('Entrées', report.hospitalizations.admitted); row('Sorties', report.hospitalizations.discharged)
    title('Personnel')
    row('Congés approuvés sur la période', report.staff.approved_leaves_overlapping)
    report.staff.hours_worked.forEach((h) => row(`  ${h.name}`, `${h.hours} h`))
    ensure(10); y += 6; pdf.setFontSize(8); pdf.setTextColor(130, 130, 130)
    pdf.text(`Généré par SpeedSanté+ le ${new Date().toLocaleString('fr-FR')}`, mx, y)
    pdf.save(`rapport-${year}-${String(month).padStart(2, '0')}.pdf`)
  }

  const Card = ({ label, value }) => (
    <div className="rounded-xl border border-forest-100 bg-white p-4"><p className="text-xs text-forest-700">{label}</p><p className="font-display text-2xl text-forest-900 font-semibold">{value}</p></div>
  )

  return (
    <div>
      <h2 className="font-display text-xl font-semibold text-forest-900 mb-4">Rapport mensuel</h2>
      <div className="flex flex-wrap items-end gap-3 mb-4">
        <label className="text-xs text-forest-700">Mois
          <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className="block rounded-lg border border-forest-100 px-2 py-1.5 text-sm bg-white">
            {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{new Date(2000, i, 1).toLocaleString('fr-FR', { month: 'long' })}</option>)}
          </select></label>
        <label className="text-xs text-forest-700">Année
          <input type="number" min={2000} max={2100} value={year} onChange={(e) => setYear(Number(e.target.value))} className="block w-24 rounded-lg border border-forest-100 px-2 py-1.5 text-sm" /></label>
        <button onClick={downloadPdf} disabled={!report} className="rounded-full bg-[var(--portal-accent)] text-white px-4 py-1.5 text-sm font-semibold disabled:opacity-50">Télécharger PDF</button>
        <button onClick={downloadExcel} disabled={!report} className="rounded-full border border-[var(--portal-accent)] text-forest-900 px-4 py-1.5 text-sm font-semibold disabled:opacity-50">Télécharger Excel</button>
      </div>
      {error && <p role="alert" className="text-clay-600 mb-3 text-sm">{error}</p>}
      {loading && <p className="text-forest-700 text-sm">Calcul en cours…</p>}
      {report && !loading && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Card label="Rendez-vous" value={report.appointments.total} />
          <Card label="Patients distincts" value={report.appointments.distinct_patients} />
          <Card label="Facturé" value={money(report.billing.invoiced)} />
          <Card label="Encaissé (mois)" value={money(report.billing.collected_in_month)} />
          <Card label="Réservations pharmacie" value={report.pharmacy.reservations_total} />
          <Card label="Analyses labo" value={report.laboratory.tests_total} />
          <Card label="Hospitalisations (entrées)" value={report.hospitalizations.admitted} />
          <Card label="Hospitalisations (sorties)" value={report.hospitalizations.discharged} />
        </div>
      )}
    </div>
  )
}
