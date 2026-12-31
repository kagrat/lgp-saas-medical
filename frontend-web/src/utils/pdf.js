import jsPDF from 'jspdf'

/**
 * Genere un PDF simple cote client (aucun appel serveur) pour une
 * ordonnance, un resultat de labo, ou tout document texte du dossier
 * de sante. Mise en page volontairement sobre - lisible et imprimable.
 */
export function downloadDocumentAsPdf({ title, subtitle, meta, content, filename, dossierNumber }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const marginX = 20
  let y = 25

  doc.setFontSize(10)
  doc.setTextColor(120, 120, 120)
  doc.text('SpeedSanté+', marginX, y)
  y += 12

  doc.setFontSize(16)
  doc.setTextColor(20, 40, 30)
  doc.text(title, marginX, y)
  y += 8

  if (subtitle) {
    doc.setFontSize(11)
    doc.setTextColor(90, 90, 90)
    doc.text(subtitle, marginX, y)
    y += 8
  }

  // Numero de dossier patient: identifie sans ambiguite le document (ordonnances comprises).
  if (dossierNumber) {
    doc.setFontSize(11)
    doc.setTextColor(20, 40, 30)
    doc.text(`N° de dossier patient : ${dossierNumber}`, marginX, y)
    y += 7
  }

  if (meta && meta.length > 0) {
    doc.setFontSize(9)
    doc.setTextColor(110, 110, 110)
    meta.forEach((line) => {
      doc.text(line, marginX, y)
      y += 5
    })
    y += 4
  }

  doc.setDrawColor(220, 220, 220)
  doc.line(marginX, y, 210 - marginX, y)
  y += 10

  doc.setFontSize(11)
  doc.setTextColor(30, 30, 30)
  const lines = doc.splitTextToSize(content || '', 210 - marginX * 2)
  doc.text(lines, marginX, y)

  doc.save(filename || 'document.pdf')
}

/**
 * ORDONNANCE: mise en page officielle (en-tete etablissement, medecin, patient,
 * medicaments numerotes, analyses, zone de signature/cachet). Meme rendu pour
 * l'impression et le telechargement.
 */
export function buildPrescriptionPdf({ doc: d, patientName }) {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
  const mx = 20
  const right = 210 - mx
  let y = 22
  const ensure = (needed) => { if (y + needed > 270) { pdf.addPage(); y = 22 } }

  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(15); pdf.setTextColor(20, 40, 30)
  pdf.text(d.establishment_name || 'SpeedSanté+', mx, y)
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(110, 110, 110)
  pdf.text(`Date : ${new Date(d.created_at).toLocaleDateString('fr-FR')}`, right, y, { align: 'right' })
  y += 6
  pdf.text(`Dr ${String(d.doctor_name || '').replace(/^Dr\.?\s+/i, '')}`, mx, y)
  y += 5
  pdf.setDrawColor(31, 111, 92); pdf.setLineWidth(0.6); pdf.line(mx, y, right, y)
  y += 12

  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(18); pdf.setTextColor(20, 40, 30)
  pdf.text('ORDONNANCE', 105, y, { align: 'center' })
  y += 12

  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(11)
  if (patientName) { pdf.text(`Patient : ${patientName}`, mx, y); y += 6 }
  if (d.dossier_number) { pdf.text(`N° de dossier : ${d.dossier_number}`, mx, y); y += 6 }
  y += 4

  const items = d.prescription_items || []
  if (items.length) {
    pdf.setFont('helvetica', 'bold'); pdf.text('Médicaments', mx, y); y += 7
    pdf.setFont('helvetica', 'normal')
    items.forEach((it, i) => {
      const head = `${i + 1}. ${it.medication_name}${it.quantity > 1 ? `  (x${it.quantity})` : ''}`
      ensure(14)
      pdf.setFont('helvetica', 'bold'); pdf.text(head, mx, y); y += 5.5
      pdf.setFont('helvetica', 'normal')
      if (it.dosage_instructions) {
        const lines = pdf.splitTextToSize(it.dosage_instructions, right - mx - 6)
        ensure(lines.length * 5 + 3)
        pdf.setTextColor(70, 70, 70); pdf.text(lines, mx + 6, y); pdf.setTextColor(20, 40, 30)
        y += lines.length * 5
      }
      y += 3
    })
    y += 3
  }

  const labs = d.prescription_lab_items || []
  if (labs.length) {
    ensure(16)
    pdf.setFont('helvetica', 'bold'); pdf.text('Analyses demandées', mx, y); y += 7
    pdf.setFont('helvetica', 'normal')
    labs.forEach((t, i) => {
      ensure(7)
      pdf.text(`${i + 1}. ${t.test_name}${t.sample_type ? ` - ${t.sample_type}` : ''}`, mx, y); y += 6
    })
    y += 3
  }

  if (d.content && !items.length && !labs.length) {
    pdf.splitTextToSize(d.content, right - mx).forEach((line) => { ensure(6); pdf.text(line, mx, y); y += 5.5 })
  } else if (d.content) {
    ensure(14)
    pdf.setFont('helvetica', 'bold'); pdf.text('Observations', mx, y); y += 6
    pdf.setFont('helvetica', 'normal')
    pdf.splitTextToSize(d.content, right - mx).forEach((line) => { ensure(6); pdf.text(line, mx, y); y += 5.5 })
  }

  ensure(45)
  y = Math.max(y + 12, 225)
  pdf.setFontSize(10); pdf.setTextColor(90, 90, 90)
  pdf.text('Signature et cachet du médecin', right, y, { align: 'right' })
  pdf.setDrawColor(180, 180, 180); pdf.setLineWidth(0.3); pdf.rect(right - 70, y + 3, 70, 28)
  pdf.setFontSize(8)
  pdf.text('Document généré par SpeedSanté+ - ordonnance valable uniquement avec signature du prescripteur.', 105, 287, { align: 'center' })
  return pdf
}

export function downloadPrescriptionPdf(args) {
  const name = String(args.doc.title || 'ordonnance').replace(/[^a-z0-9]/gi, '_')
  buildPrescriptionPdf(args).save(`${name}.pdf`)
}

/**
 * IMPRESSION directe de l'ordonnance: la page est remplacee a l'impression par
 * une mise en page A4 construite en DOM (texte via textContent: aucune
 * injection possible), puis la boite d'impression du systeme s'ouvre
 * (imprimante ou "Enregistrer en PDF"). Pas de fenetre popup ni d'iframe
 * (bloques par la politique de securite du site).
 */
export function printPrescription({ doc: d, patientName }) {
  const old = document.getElementById('rx-print')
  if (old) old.remove()
  const root = document.createElement('div')
  root.id = 'rx-print'
  const add = (tag, text, style = '', parent = root) => {
    const el = document.createElement(tag)
    if (text != null) el.textContent = text
    if (style) el.setAttribute('style', style)
    parent.appendChild(el)
    return el
  }
  const head = add('div', null, 'display:flex;justify-content:space-between;border-bottom:2px solid #1f6f5c;padding-bottom:8px;margin-bottom:18px')
  const left = add('div', null, '', head)
  add('div', d.establishment_name || 'SpeedSanté+', 'font-size:20px;font-weight:700', left)
  add('div', `Dr ${String(d.doctor_name || '').replace(/^Dr\.?\s+/i, '')}`, 'font-size:13px;color:#555', left)
  add('div', `Date : ${new Date(d.created_at).toLocaleDateString('fr-FR')}`, 'font-size:13px;color:#555', head)
  add('h1', 'ORDONNANCE', 'text-align:center;font-size:24px;letter-spacing:3px;margin:0 0 18px')
  if (patientName) add('p', `Patient : ${patientName}`, 'margin:2px 0;font-size:14px')
  if (d.dossier_number) add('p', `N° de dossier : ${d.dossier_number}`, 'margin:2px 0 16px;font-size:14px')

  const items = d.prescription_items || []
  if (items.length) {
    add('h2', 'Médicaments', 'font-size:16px;margin:14px 0 6px')
    const ol = add('ol', null, 'padding-left:20px;margin:0')
    items.forEach((it) => {
      const li = add('li', null, 'margin-bottom:8px;font-size:14px', ol)
      add('strong', `${it.medication_name}${it.quantity > 1 ? `  (x${it.quantity})` : ''}`, '', li)
      if (it.dosage_instructions) add('div', it.dosage_instructions, 'color:#444;font-size:13px', li)
    })
  }
  const labs = d.prescription_lab_items || []
  if (labs.length) {
    add('h2', 'Analyses demandées', 'font-size:16px;margin:14px 0 6px')
    const ol = add('ol', null, 'padding-left:20px;margin:0')
    labs.forEach((t) => add('li', `${t.test_name}${t.sample_type ? ` - ${t.sample_type}` : ''}`, 'margin-bottom:4px;font-size:14px', ol))
  }
  if (d.content) {
    if (items.length || labs.length) add('h2', 'Observations', 'font-size:16px;margin:14px 0 6px')
    add('p', d.content, 'white-space:pre-wrap;font-size:14px;margin:6px 0')
  }
  const sign = add('div', null, 'margin-top:60px;text-align:right;font-size:13px;color:#555')
  add('div', 'Signature et cachet du médecin', '', sign)
  add('div', null, 'display:inline-block;width:260px;height:100px;border:1px solid #bbb;margin-top:6px', sign)
  add('p', 'Document généré par SpeedSanté+ - valable uniquement avec la signature du prescripteur.',
    'position:fixed;bottom:10mm;left:0;right:0;text-align:center;font-size:10px;color:#888')

  const style = document.createElement('style')
  style.id = 'rx-print-style'
  style.textContent = '#rx-print{display:none}@media print{#rx-print *{font-family:inherit!important}body.rx-printing>*:not(#rx-print){display:none!important}body.rx-printing #rx-print{display:block;font-family:Helvetica,Arial,sans-serif;color:#142822;padding:12mm 15mm}@page{size:A4;margin:0}}'
  if (!document.getElementById('rx-print-style')) document.head.appendChild(style)
  document.body.appendChild(root)
  document.body.classList.add('rx-printing')
  const cleanup = () => { document.body.classList.remove('rx-printing'); root.remove(); window.removeEventListener('afterprint', cleanup) }
  window.addEventListener('afterprint', cleanup)
  try { window.print() } catch { cleanup(); downloadPrescriptionPdf({ doc: d, patientName }) }
}
