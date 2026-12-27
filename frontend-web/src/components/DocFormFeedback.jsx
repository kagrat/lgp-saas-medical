/**
 * Retour visible JUSTE SOUS le bouton "Ajouter au dossier": pourquoi il est grise
 * (titre trop court, contenu vide) et, en cas de refus du serveur, la raison exacte.
 * Avant, l'erreur s'affichait tout en haut de la page, hors de l'ecran pendant la
 * consultation: le medecin voyait simplement "le bouton ne marche pas".
 */
export default function DocFormFeedback({ title, content, error, hasAppointment = true }) {
  let hint = ''
  if (!hasAppointment) hint = 'Choisis la consultation concernée.'
  else if (!title.trim()) hint = 'Renseigne un titre (au moins 2 caractères) pour activer le bouton.'
  else if (title.trim().length < 2) hint = 'Le titre doit contenir au moins 2 caractères.'
  else if (!content.trim()) hint = 'Renseigne le contenu (notes, ordonnance…) pour activer le bouton.'
  return (
    <>
      {hint && <p className="text-xs text-forest-700 mt-2">{hint}</p>}
      {error && <p role="alert" className="text-sm text-clay-600 mt-2">{error}</p>}
    </>
  )
}

export const docFormInvalid = (title, content) => title.trim().length < 2 || !content.trim()
