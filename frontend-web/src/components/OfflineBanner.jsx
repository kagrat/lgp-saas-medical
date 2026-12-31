import { useEffect, useState } from 'react'
import { WifiOff } from 'lucide-react'

/** Bandeau "hors ligne": previent le personnel que rien n'est enregistre tant que la connexion est coupee. */
export default function OfflineBanner() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine)
  const [justBack, setJustBack] = useState(false)

  useEffect(() => {
    const down = () => { setOnline(false); setJustBack(false) }
    const up = () => { setOnline(true); setJustBack(true); setTimeout(() => setJustBack(false), 4000) }
    window.addEventListener('offline', down)
    window.addEventListener('online', up)
    return () => { window.removeEventListener('offline', down); window.removeEventListener('online', up) }
  }, [])

  if (online && !justBack) return null
  return (
    <div role="status" aria-live="polite"
      className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-[100] rounded-full px-5 py-2 text-sm font-medium shadow-lg flex items-center gap-2 ${online ? 'bg-success-700 text-white' : 'bg-amber-500 text-forest-900'}`}>
      <WifiOff className="w-4 h-4" strokeWidth={2} />
      {online ? 'Connexion rétablie.' : "Hors ligne : l'application reste ouverte, mais rien n'est enregistré tant que la connexion n'est pas revenue."}
    </div>
  )
}
