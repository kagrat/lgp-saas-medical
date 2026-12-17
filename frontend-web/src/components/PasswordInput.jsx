import { useEffect, useRef, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'

/**
 * Champ mot de passe avec bouton "voir / masquer" (retour de M. Faustin:
 * "pouvoir voir les mots de passe qu'on tape pour s'assurer que c'est bon
 * avant de valider").
 *
 * Securite: le mot de passe n'est montre QUE sur action explicite de
 * l'utilisateur, et se re-masque tout seul apres 20 secondes, quand on envoie
 * le formulaire, et quand on quitte l'onglet - pour qu'un mot de passe
 * affiche ne reste jamais a l'ecran par oubli.
 * Accepte les memes proprietes qu'un <input>; les classes de placement en
 * grille (col-span) sont appliquees au conteneur.
 */
const AUTO_HIDE_MS = 20000

export default function PasswordInput({ className = '', autoComplete, ...props }) {
  const [visible, setVisible] = useState(false)
  const inputRef = useRef(null)

  const tokens = className.split(/\s+/).filter(Boolean)
  const layout = tokens.filter((t) => /(^|:)col-span-\d+$/.test(t)).join(' ')
  const inputClasses = tokens.filter((t) => !/(^|:)col-span-\d+$/.test(t)).join(' ')

  useEffect(() => {
    if (!visible) return undefined
    const timer = setTimeout(() => setVisible(false), AUTO_HIDE_MS)
    const hide = () => setVisible(false)
    const form = inputRef.current?.form
    form?.addEventListener('submit', hide)
    const onVisibility = () => { if (document.hidden) hide() }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearTimeout(timer)
      form?.removeEventListener('submit', hide)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [visible])

  return (
    <div className={`relative ${layout}`}>
      <input
        {...props}
        ref={inputRef}
        type={visible ? 'text' : 'password'}
        autoComplete={autoComplete || (visible ? 'off' : undefined)}
        className={`${inputClasses} pr-11`}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
        aria-pressed={visible}
        title={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
        className="absolute inset-y-0 right-0 px-3 text-forest-700 hover:text-forest-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-700 rounded-r-lg"
      >
        {visible ? <EyeOff className="w-5 h-5" strokeWidth={1.75} /> : <Eye className="w-5 h-5" strokeWidth={1.75} />}
      </button>
    </div>
  )
}
