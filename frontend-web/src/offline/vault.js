// Coffre local chiffre (IndexedDB): cache des lectures + file d'attente des ecritures.
// Un coffre par utilisateur. Regles voulues par l'etablissement:
//  - on n'efface JAMAIS une donnee non synchronisee (ni apres des PIN faux, ni a la deconnexion);
//  - apres des PIN faux repetes: delais croissants puis verrouillage complet (deblocage par le secret de secours);
//  - verrouillage automatique apres inactivite.
import {
  PBKDF2_ITERATIONS, b64, unb64, randomBytes, deriveKeyFromPin, deriveKeyFromSecret, newMasterKey,
  wrapMasterKey, unwrapMasterKey, encryptJson, decryptJson,
} from './crypto'

const DB_PREFIX = 'lgp-offline-v1-'
export const MAX_CACHE_ENTRIES = 600
export const MAX_ENTRY_BYTES = 2 * 1024 * 1024
export const FREE_ATTEMPTS = 5          // essais sans delai
export const HARD_LOCK_AFTER = 10       // au-dela: verrouillage complet
const BASE_DELAY_MS = 60 * 1000
const MAX_DELAY_MS = 15 * 60 * 1000

let userId = null
let dbPromise = null
let masterKey = null
// Delai d'inactivite avant verrouillage: 5 min par defaut, reglable entre 0,1 et 30 min (jamais plus lache).
function configuredIdleMs() {
  try {
    const v = parseFloat(localStorage.getItem('lgp_desktop_idle_minutes'))
    if (Number.isFinite(v)) return Math.min(30, Math.max(0.1, v)) * 60 * 1000
  } catch { /* stockage indisponible */ }
  return 5 * 60 * 1000
}
let idleMs = configuredIdleMs()
let idleTimer = null
const listeners = new Set()
const emit = () => listeners.forEach((fn) => { try { fn() } catch { /* listener */ } })
export const onVaultChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }

function openDb(uid) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_PREFIX + uid, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      db.createObjectStore('meta')
      db.createObjectStore('cache')
      db.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

const db = () => dbPromise
function tx(store, mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction(store, mode)
    const res = fn(t.objectStore(store))
    t.oncomplete = () => resolve(res && 'result' in res ? res.result : undefined)
    t.onerror = () => reject(t.error)
    t.onabort = () => reject(t.error)
  }))
}
const metaGet = (k) => tx('meta', 'readonly', (s) => s.get(k))
const metaSet = (k, v) => tx('meta', 'readwrite', (s) => { s.put(v, k) })

/** Selectionne le coffre de l'utilisateur connecte (ne le deverrouille pas). */
export async function selectUser(uid) {
  if (uid === userId) return
  lock()
  userId = uid
  dbPromise = uid ? openDb(uid) : null
  emit()
}
export const currentUser = () => userId
export const isUnlocked = () => !!masterKey

export async function vaultInfo() {
  if (!userId) return { ready: false, exists: false, locked: true }
  const salt = await metaGet('salt')
  const f = (await metaGet('failures')) || { count: 0, until: 0 }
  const now = Date.now()
  return {
    ready: true, exists: !!salt, locked: !masterKey,
    failures: f.count, waitMs: Math.max(0, f.until - now),
    hardLocked: f.count >= HARD_LOCK_AFTER,
  }
}

const pinOk = (pin) => /^\d{6}$/.test(pin || '')

export async function createVault(pin, recoverySecretB64) {
  if (!userId) throw new Error('Aucun utilisateur')
  if (!pinOk(pin)) throw new Error('Le code PIN doit contenir exactement 6 chiffres.')
  if (await metaGet('salt')) throw new Error('Un coffre existe déjà.')
  const salt = randomBytes(16)
  const K = await newMasterKey()
  const byPin = await wrapMasterKey(K, await deriveKeyFromPin(pin, salt))
  const byRecovery = await wrapMasterKey(K, await deriveKeyFromSecret(unb64(recoverySecretB64), 'lgp-offline-vault-v1'))
  await metaSet('salt', b64(salt))
  await metaSet('iterations', PBKDF2_ITERATIONS)
  await metaSet('wrappedByPin', byPin)
  await metaSet('wrappedByRecovery', byRecovery)
  await metaSet('failures', { count: 0, until: 0 })
  masterKey = await unwrapMasterKey(byPin, await deriveKeyFromPin(pin, salt))
  startIdleWatch()
  emit()
}

/** Resultat: {ok:true} | {ok:false, reason:'wrong'|'wait'|'hard', waitMs, remaining} */
export async function unlock(pin) {
  const info = await vaultInfo()
  if (!info.exists) return { ok: false, reason: 'none' }
  if (info.hardLocked) return { ok: false, reason: 'hard' }
  if (info.waitMs > 0) return { ok: false, reason: 'wait', waitMs: info.waitMs }
  if (!pinOk(pin)) return { ok: false, reason: 'format' }
  try {
    const salt = unb64(await metaGet('salt'))
    const iterations = (await metaGet('iterations')) || PBKDF2_ITERATIONS
    masterKey = await unwrapMasterKey(await metaGet('wrappedByPin'), await deriveKeyFromPin(pin, salt, iterations))
    await metaSet('failures', { count: 0, until: 0 })
    startIdleWatch()
    emit()
    return { ok: true }
  } catch {
    const count = info.failures + 1
    const over = count - FREE_ATTEMPTS
    const wait = over >= 0 ? Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** over) : 0
    await metaSet('failures', { count, until: Date.now() + wait })
    emit()
    return { ok: false, reason: count >= HARD_LOCK_AFTER ? 'hard' : wait ? 'wait' : 'wrong', waitMs: wait,
      remaining: Math.max(0, FREE_ATTEMPTS - count) }
  }
}

/** Deblocage / nouveau PIN grace au secret de secours (delivre par le serveur apres connexion par mot de passe). */
export async function resetPinWithRecovery(recoverySecretB64, newPin) {
  if (!pinOk(newPin)) throw new Error('Le code PIN doit contenir exactement 6 chiffres.')
  const wrapped = await metaGet('wrappedByRecovery')
  if (!wrapped) throw new Error('Aucun coffre à débloquer.')
  const recoveryKey = await deriveKeyFromSecret(unb64(recoverySecretB64), 'lgp-offline-vault-v1')
  // Version extractible de K, uniquement le temps de la re-enveloppe.
  const raw = await crypto.subtle.unwrapKey('raw', unb64(wrapped.data), recoveryKey,
    { name: 'AES-GCM', iv: unb64(wrapped.iv) }, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
  const salt = randomBytes(16)
  const pinKey = await deriveKeyFromPin(newPin, salt)
  const byPin = await wrapMasterKey(raw, pinKey)
  await metaSet('salt', b64(salt))
  await metaSet('iterations', PBKDF2_ITERATIONS)
  await metaSet('wrappedByPin', byPin)
  await metaSet('failures', { count: 0, until: 0 })
  masterKey = await unwrapMasterKey(byPin, pinKey)
  startIdleWatch()
  emit()
}

export function lock() {
  masterKey = null
  clearTimeout(idleTimer)
  idleTimer = null
  emit()
}

export function setIdleTimeout(ms) { idleMs = ms; if (masterKey) resetIdle() }
function resetIdle() { clearTimeout(idleTimer); idleMs = configuredIdleMs(); idleTimer = setTimeout(lock, idleMs) }
let watching = false
function startIdleWatch() {
  resetIdle()
  if (watching || typeof window === 'undefined') return
  watching = true
  ;['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((e) => window.addEventListener(e, () => { if (masterKey) resetIdle() }, { passive: true }))
}

function needKey() { if (!masterKey) throw new Error('VAULT_LOCKED'); return masterKey }

// ---------------------------------------------------------------- cache des lectures
export async function cachePut(key, value) {
  const k = needKey()
  const size = JSON.stringify(value).length
  if (size > MAX_ENTRY_BYTES) return
  const rec = await encryptJson(k, { value, ts: Date.now() })
  await tx('cache', 'readwrite', (s) => { s.put(rec, key) })
  const count = await tx('cache', 'readonly', (s) => s.count())
  if (count > MAX_CACHE_ENTRIES) await evictOldest(count - MAX_CACHE_ENTRIES)
}

async function evictOldest(n) {
  // Le cache n'est qu'une copie de lecture (la source de verite est le serveur): on peut l'elaguer.
  const k = needKey()
  const entries = await tx('cache', 'readonly', (s) => s.getAll())
  const keys = await tx('cache', 'readonly', (s) => s.getAllKeys())
  const dated = []
  for (let i = 0; i < entries.length; i++) {
    try { dated.push({ key: keys[i], ts: (await decryptJson(k, entries[i])).ts }) } catch { dated.push({ key: keys[i], ts: 0 }) }
  }
  dated.sort((a, b) => a.ts - b.ts)
  await tx('cache', 'readwrite', (s) => { dated.slice(0, n).forEach((d) => s.delete(d.key)) })
}

export async function cacheGet(key) {
  const k = needKey()
  const rec = await tx('cache', 'readonly', (s) => s.get(key))
  if (!rec) return null
  try { return await decryptJson(k, rec) } catch { return null }
}

// ---------------------------------------------------------------- file d'attente (jamais purgee automatiquement)
export async function outboxAdd(op) {
  const k = needKey()
  const rec = { ...(await encryptJson(k, op)), createdAt: Date.now() }
  const seq = await new Promise((resolve, reject) => {
    db().then((d) => {
      const t = d.transaction('outbox', 'readwrite')
      const r = t.objectStore('outbox').add(rec)
      r.onsuccess = () => resolve(r.result)
      t.onerror = () => reject(t.error)
    })
  })
  emit()
  return seq
}

export async function outboxList() {
  const k = needKey()
  const rows = await tx('outbox', 'readonly', (s) => s.getAll())
  const out = []
  for (const r of rows) {
    try { out.push({ seq: r.seq, ...(await decryptJson(k, r)) }) } catch { out.push({ seq: r.seq, corrupted: true, label: 'Entrée illisible', status: 'failed' }) }
  }
  return out
}

export async function outboxUpdate(seq, op) {
  const k = needKey()
  const rec = { ...(await encryptJson(k, op)), seq, createdAt: op.createdAt || Date.now() }
  await tx('outbox', 'readwrite', (s) => { s.put(rec) })
  emit()
}

export async function outboxRemove(seq) {
  await tx('outbox', 'readwrite', (s) => { s.delete(seq) })
  emit()
}

// Compteurs lisibles sans deverrouiller (nombre de lignes seulement, aucun contenu).
export async function outboxCount() {
  if (!userId) return 0
  try { return await tx('outbox', 'readonly', (s) => s.count()) } catch { return 0 }
}

export const metaRead = metaGet
export const metaWrite = metaSet
