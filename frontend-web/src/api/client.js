import axios from 'axios'
import { installOffline } from '../offline/engine'
import * as offlineVault from '../offline/vault'

/**
 * Client API unique, "conscient" de sa cible (web ou desktop). Detection
 * a l'execution (pas a la compilation): les deux applications sont
 * construites en un seul passage Vite (voir vite.config.js, deux points
 * d'entree html), donc une variable d'environnement classique serait
 * identique pour les deux. Chaque fichier HTML pose son propre marqueur
 * (voir desktop.html) que ce fichier lit au demarrage.
 */
const CLIENT_TYPE = (typeof window !== 'undefined' && window.__LGP_CLIENT_TYPE__) || 'web'
const STORAGE_PREFIX = CLIENT_TYPE === 'desktop' ? 'lgp_desktop_' : 'lgp_'
// CORRECTIF (bug reel decouvert en test): window.location.href plus bas est
// une VRAIE navigation de document, pas un changement de route interne au
// HashRouter. Pointer vers "/" faisait atterrir Electron sur index.html
// (l'app PATIENT, via la regle de reecriture generique de Vercel) au lieu
// de desktop.html des qu'une session expirait - meme categorie de bug que
// celui deja corrige pour Ctrl+R, mais celui-ci le contournait
// completement puisqu'il ne s'agit pas d'un routage client-side.
const LOGIN_PATH = CLIENT_TYPE === 'desktop' ? '/desktop.html' : '/connexion'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000'

const api = axios.create({
  baseURL: API_URL,
  headers: { 'X-Client-Type': CLIENT_TYPE },
})

// Mode hors ligne: uniquement pour l'application desktop (poste d'un etablissement).
// Le site patient ne conserve jamais de donnees de sante sur l'appareil.
if (CLIENT_TYPE === 'desktop') {
  installOffline(api, { prefix: STORAGE_PREFIX, baseURL: API_URL })
}

function userIdFromToken(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(part)).sub || null
  } catch { return null }
}

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(`${STORAGE_PREFIX}token`)
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const isAuthFailure = error.response && error.response.status === 401
    const previousRole = localStorage.getItem(`${STORAGE_PREFIX}role`)
    const wasLoggedIn = !!localStorage.getItem(`${STORAGE_PREFIX}token`)

    if (isAuthFailure && wasLoggedIn) {
      if (previousRole) {
        sessionStorage.setItem(`${STORAGE_PREFIX}last_role_before_expiry`, previousRole)
      }
      if (CLIENT_TYPE === 'desktop') offlineVault.lock()
      localStorage.removeItem(`${STORAGE_PREFIX}token`)
      localStorage.removeItem(`${STORAGE_PREFIX}role`)
      localStorage.removeItem(`${STORAGE_PREFIX}establishment_id`)
      sessionStorage.setItem(`${STORAGE_PREFIX}session_expired`, '1')
      window.location.href = LOGIN_PATH
      return new Promise(() => {})
    }
    return Promise.reject(error)
  }
)

export function saveSession(token, role, establishmentId) {
  localStorage.setItem(`${STORAGE_PREFIX}token`, token)
  localStorage.setItem(`${STORAGE_PREFIX}role`, role)
  const uid = userIdFromToken(token)
  if (uid) localStorage.setItem(`${STORAGE_PREFIX}user_id`, uid)
  if (establishmentId) localStorage.setItem(`${STORAGE_PREFIX}establishment_id`, establishmentId)
  sessionStorage.removeItem(`${STORAGE_PREFIX}last_role_before_expiry`)
}

export function clearSession() {
  // Deconnexion: le coffre est verrouille (cle effacee de la memoire) mais JAMAIS vide.
  if (CLIENT_TYPE === 'desktop') offlineVault.lock()
  localStorage.removeItem(`${STORAGE_PREFIX}token`)
  localStorage.removeItem(`${STORAGE_PREFIX}role`)
  localStorage.removeItem(`${STORAGE_PREFIX}establishment_id`)
  sessionStorage.removeItem(`${STORAGE_PREFIX}last_role_before_expiry`)
}

export function getRole() {
  return localStorage.getItem(`${STORAGE_PREFIX}role`)
}

export function getLastRoleBeforeExpiry() {
  return sessionStorage.getItem(`${STORAGE_PREFIX}last_role_before_expiry`)
}

export function consumeSessionExpiredFlag() {
  const wasExpired = sessionStorage.getItem(`${STORAGE_PREFIX}session_expired`) === '1'
  sessionStorage.removeItem(`${STORAGE_PREFIX}session_expired`)
  return wasExpired
}

export function getErrorMessage(err, fallback = 'Une erreur est survenue. Réessaie.') {
  const detail = err?.response?.data?.detail
  if (!detail) return fallback
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    return detail.map((d) => (typeof d === 'string' ? d : d.msg || JSON.stringify(d))).join(' - ')
  }
  return fallback
}

export default api
