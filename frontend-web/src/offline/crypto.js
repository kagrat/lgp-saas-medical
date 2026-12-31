// Primitives de chiffrement du coffre hors ligne (WebCrypto uniquement, aucune dependance).
// - Donnees: AES-256-GCM, IV aleatoire de 96 bits par enregistrement.
// - Cle maitresse K (aleatoire): jamais stockee en clair; seulement "enveloppee" (wrapKey) par
//   (1) une cle derivee du PIN (PBKDF2-SHA256, sel aleatoire, 600 000 iterations) et
//   (2) une cle de secours derivee d'un secret delivre par le serveur apres authentification.
const enc = new TextEncoder()
const dec = new TextDecoder()

export function b64(buf) {
  const bytes = new Uint8Array(buf)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
export function unb64(str) {
  const s = atob(str)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}
export const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n))

export const PBKDF2_ITERATIONS = 600000

export async function deriveKeyFromPin(pin, salt, iterations = PBKDF2_ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base,
    { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey'])
}

export async function deriveKeyFromSecret(secretBytes, info) {
  const base = await crypto.subtle.importKey('raw', secretBytes, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode(info) }, base,
    { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey'])
}

export const newMasterKey = () =>
  crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])

export async function wrapMasterKey(masterKey, wrappingKey) {
  const iv = randomBytes(12)
  const wrapped = await crypto.subtle.wrapKey('raw', masterKey, wrappingKey, { name: 'AES-GCM', iv })
  return { iv: b64(iv), data: b64(wrapped) }
}

// Renvoie une cle NON extractible: une fois chargee en memoire, elle ne peut plus etre exportee.
export function unwrapMasterKey(wrapped, wrappingKey) {
  return crypto.subtle.unwrapKey('raw', unb64(wrapped.data), wrappingKey, { name: 'AES-GCM', iv: unb64(wrapped.iv) },
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export async function encryptJson(key, value) {
  const iv = randomBytes(12)
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(value)))
  return { iv: b64(iv), ct: b64(ct) }
}

export async function decryptJson(key, record) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(record.iv) }, key, unb64(record.ct))
  return JSON.parse(dec.decode(pt))
}
