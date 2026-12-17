import { useCallback, useEffect, useRef, useState } from 'react'
import { Bell } from 'lucide-react'
import api from '../api/client'

/**
 * Centre de notifications (cloche).
 *
 *  - scope="staff" (defaut): notifications de l'etablissement et celles qui
 *    visent personnellement le membre du personnel connecte.
 *  - scope="patient": uniquement les notifications adressees au compte du
 *    patient (rendez-vous, commandes, messages) - demande de M. Faustin.
 *
 * Fermeture (retour de M. Faustin: "un clic n'importe ou doit la fermer"):
 * un clic ou un appui en dehors de la liste, ou la touche Echap, la ferme.
 */
const ENDPOINTS = {
  staff: { list: '/notifications/establishment', read: (id) => `/notifications/${id}/read`, readAll: '/notifications/read-all' },
  patient: { list: '/notifications/mine', read: (id) => `/notifications/mine/${id}/read`, readAll: '/notifications/mine/read-all' },
}

export default function NotificationBell({ onOpen, scope = 'staff' }) {
  const api_ = ENDPOINTS[scope] || ENDPOINTS.staff
  const [notifications, setNotifications] = useState([])
  const [open, setOpen] = useState(false)
  const containerRef = useRef(null)

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(api_.list)
      setNotifications(data)
    } catch {
      // silencieux: la cloche ne doit jamais gener l'ecran
    }
  }, [api_.list])

  useEffect(() => {
    load()
    const interval = setInterval(load, 60000) // rafraichit toutes les minutes
    return () => clearInterval(interval)
  }, [load])

  // Fermeture par clic/appui exterieur ou Echap, active seulement quand la liste est ouverte.
  useEffect(() => {
    if (!open) return undefined
    function onPointerDown(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) setOpen(false)
    }
    function onKeyDown(e) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('touchstart', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('touchstart', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const unreadCount = notifications.filter((n) => !n.is_read).length

  async function markRead(id) {
    try {
      await api.patch(api_.read(id))
      await load()
    } catch {
      // silencieux, pas bloquant
    }
  }

  // Clic sur une notification: marque comme lue, ferme la liste et, si le
  // portail sait ouvrir la cible (dossier / rendez-vous / commande), l'ouvre.
  function handleClick(n) {
    if (!n.is_read) markRead(n.id)
    if (onOpen && (scope === 'patient' || n.appointment_id || n.patient_id)) {
      setOpen(false)
      onOpen(n)
    }
  }

  async function markAllRead() {
    try {
      await api.post(api_.readAll)
      await load()
    } catch {
      // silencieux, pas bloquant
    }
  }

  const opensSomething = (n) => onOpen && (scope === 'patient' ? n.notification_type?.startsWith('patient_') : (n.appointment_id || n.patient_id))

  return (
    <div className="relative" ref={containerRef}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="relative p-2 rounded-full hover:bg-forest-50 transition"
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} non lues)` : 'Notifications'}
        aria-expanded={open}
      >
        <Bell className="w-5 h-5 text-forest-900" strokeWidth={1.75} />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 bg-clay-600 text-white text-xs rounded-full w-4 h-4 flex items-center justify-center">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] bg-white border border-forest-100 rounded-xl shadow-lg z-30 max-h-96 overflow-y-auto">
          <div className="flex justify-between items-center p-3 border-b border-forest-100">
            <p className="text-sm font-medium text-forest-900">Notifications</p>
            {unreadCount > 0 && (
              <button onClick={markAllRead} className="text-xs text-amber-600 hover:underline">Tout marquer comme lu</button>
            )}
          </div>
          {notifications.length === 0 && <p className="text-sm text-forest-700 p-4">Aucune notification.</p>}
          {notifications.map((n) => (
            <button
              key={n.id}
              onClick={() => handleClick(n)}
              className={`block w-full text-left p-3 border-b border-forest-50 hover:bg-forest-50 transition ${!n.is_read ? 'bg-amber-500/5' : ''}`}
            >
              <p className="text-sm text-forest-900 font-medium">{n.title}</p>
              <p className="text-xs text-forest-700">{n.message}</p>
              <p className="text-xs text-forest-500 mt-1">{new Date(n.created_at).toLocaleString('fr-FR')}</p>
              {opensSomething(n) && (
                <p className="text-xs text-amber-600 font-medium mt-1">{scope === 'patient' ? 'Ouvrir →' : 'Ouvrir le dossier →'}</p>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
