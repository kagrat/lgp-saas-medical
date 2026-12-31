// Moteur hors ligne: branche le coffre sur le client HTTP (axios).
//  - LECTURES (GET): reponse memorisee (chiffree) a chaque succes; servie depuis le coffre si le reseau est coupe.
//  - ECRITURES autorisees (rules.js): envoyees avec une cle d'idempotence; si le reseau est coupe, mises en file
//    d'attente (chiffree) et rejouees dans l'ordre au retour du reseau. Un rejeu ne cree jamais de doublon.
//  - Une operation refusee par le serveur n'est JAMAIS supprimee: elle passe en "a traiter" avec le motif.
import axios from 'axios'
import * as vault from './vault'
import { matchWrite, PREFETCH, PREFETCH_DETAILS } from './rules'

const state = {
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  syncing: false, pending: 0, failed: 0, needsLogin: false, lastSync: null, lastError: '',
  servedFromCacheAt: null, ops: [],
}
const subs = new Set()
export const getState = () => ({ ...state })
export const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn) }
const notify = () => subs.forEach((fn) => { try { fn(getState()) } catch { /* listener */ } })

let api = null
let cfg = { prefix: '', baseURL: '' }
let raw = null
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`)
const token = () => localStorage.getItem(`${cfg.prefix}token`)
const idemKey = () => `off-${uuid()}`
const isNetworkError = (e) => !e.response && e.code !== 'ERR_CANCELED'
const cacheKeyOf = (config) => `GET ${api.getUri({ url: config.url, params: config.params, baseURL: '' })}`

export function installOffline(instance, options) {
  api = instance
  cfg = options
  raw = axios.create({ baseURL: options.baseURL, headers: { 'X-Client-Type': 'desktop' }, timeout: 30000 })

  api.interceptors.request.use(async (config) => {
    const method = (config.method || 'get').toLowerCase()
    if (method === 'get' || config.__replay) return config
    const rule = matchWrite(method, config.url)
    if (!rule) return config
    config.headers['Idempotency-Key'] = config.headers['Idempotency-Key'] || idemKey()
    config.__rule = rule
    if (!state.online) return queueAndAnswer(config, rule)
    return config
  })

  api.interceptors.response.use(
    async (response) => {
      const c = response.config
      if ((c.method || 'get').toLowerCase() === 'get' && vault.isUnlocked() && !/^\/(auth|offline)/.test(String(c.url))) {
        vault.cachePut(cacheKeyOf(c), response.data).catch(() => {})
      }
      return response
    },
    async (error) => {
      const c = error.config
      if (!c || !isNetworkError(error)) return Promise.reject(error)
      const method = (c.method || 'get').toLowerCase()
      if (method === 'get') {
        if (!vault.isUnlocked()) return Promise.reject(error)
        const hit = await vault.cacheGet(cacheKeyOf(c)).catch(() => null)
        if (!hit) return Promise.reject(offlineError("Cette information n'a pas été chargée avant la coupure : elle n'est pas disponible hors ligne."))
        state.servedFromCacheAt = hit.ts
        notify()
        return { data: hit.value, status: 200, statusText: 'OK (hors ligne)', headers: { 'x-offline-cache': String(hit.ts) }, config: c, request: {} }
      }
      if (c.__rule && !c.__replay) {
        // La requete a peut-etre atteint le serveur: la meme cle d'idempotence garantit l'absence de doublon.
        return queueAndAnswer(c, c.__rule).then((cfgWithAdapter) => cfgWithAdapter.adapter(cfgWithAdapter))
      }
      return Promise.reject(error)
    },
  )

  window.addEventListener('online', () => { state.online = true; notify(); syncNow() })
  window.addEventListener('offline', () => { state.online = false; notify() })
  vault.onVaultChange(() => { refreshOps(); if (vault.isUnlocked()) { syncNow(); warmCache() } })
  setInterval(() => { if (state.online && vault.isUnlocked()) { syncNow() } }, 30000)
  setInterval(() => { if (state.online && vault.isUnlocked()) warmCache() }, 10 * 60 * 1000)
}

function offlineError(message) {
  const e = new Error(message)
  e.isOffline = true
  e.response = { status: 0, data: { detail: message } }
  return e
}

async function queueAndAnswer(config, rule) {
  if (!vault.isUnlocked()) {
    throw offlineError('Hors ligne : déverrouillez le mode hors ligne avec votre code PIN pour enregistrer cette opération.')
  }
  let body = config.data
  if (typeof body === 'string') { try { body = JSON.parse(body) } catch { /* texte brut */ } }
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    throw offlineError("Hors ligne : l'envoi de fichiers n'est possible qu'avec une connexion.")
  }
  const tmpId = `tmp-${uuid()}`
  await vault.outboxAdd({
    key: config.headers['Idempotency-Key'], method: config.method.toUpperCase(), url: config.url, params: config.params || null,
    data: body ?? null, label: rule.label(body), tmpId, status: 'pending', attempts: 0, createdAt: Date.now(),
  })
  await refreshOps()
  const data = rule.synthetic ? rule.synthetic(body) : { id: tmpId, offline: true }
  config.adapter = async (cfg2) => ({ data: { queued: true, offline: true, ...data }, status: 202, statusText: 'En attente de synchronisation', headers: { 'x-offline-queued': '1' }, config: cfg2, request: {} })
  return config
}

async function refreshOps() {
  if (vault.isUnlocked()) {
    const ops = await vault.outboxList().catch(() => [])
    state.ops = ops
    state.pending = ops.filter((o) => o.status === 'pending').length
    state.failed = ops.filter((o) => o.status === 'failed').length
  } else {
    state.ops = []
    state.pending = await vault.outboxCount()
    state.failed = 0
  }
  notify()
}
export const refresh = refreshOps

// ------------------------------------------------------------------ synchronisation
let running = false
export async function syncNow() {
  if (running || !state.online || !vault.isUnlocked() || !token()) return
  running = true
  state.syncing = true; state.needsLogin = false; notify()
  try {
    const idmap = (await vault.metaRead('idmap')) || {}
    const ops = (await vault.outboxList()).filter((o) => o.status === 'pending')
    for (const op of ops) {
      const res = await replayOne(op, idmap)
      if (res === 'stop') break
    }
    await vault.metaWrite('idmap', idmap)
    state.lastSync = Date.now()
  } catch (e) {
    state.lastError = e.message || 'Synchronisation interrompue'
  } finally {
    running = false; state.syncing = false
    await refreshOps()
  }
}

const substitute = (value, idmap) => JSON.parse(JSON.stringify(value ?? null).replace(/tmp-[0-9a-zA-Z-]+/g, (m) => idmap[m] || m))
const hasUnknownTmp = (value) => /tmp-[0-9a-zA-Z-]+/.test(JSON.stringify(value ?? null))

async function replayOne(op, idmap) {
  const url = substitute(op.url, idmap)
  const data = substitute(op.data, idmap)
  if (hasUnknownTmp(url) || hasUnknownTmp(data)) {
    await vault.outboxUpdate(op.seq, { ...op, status: 'failed', lastError: "Dépend d'une opération précédente qui n'a pas abouti." })
    return 'next'
  }
  try {
    const res = await raw.request({
      method: op.method, url, params: op.params, data,
      headers: { Authorization: `Bearer ${token()}`, 'Idempotency-Key': op.key },
    })
    const real = res.data?.id ?? res.data?.patient_id
    if (op.tmpId && real) idmap[op.tmpId] = real
    await vault.outboxRemove(op.seq)
    return 'next'
  } catch (e) {
    if (isNetworkError(e)) { state.online = navigator.onLine; return 'stop' }
    const status = e.response.status
    if (status === 401) { state.needsLogin = true; return 'stop' }
    if (status >= 500 || status === 408 || status === 429 || (status === 409 && e.response.headers?.['retry-after'])) {
      await vault.outboxUpdate(op.seq, { ...op, attempts: (op.attempts || 0) + 1 })
      return 'stop'
    }
    const d = e.response.data?.detail
    const detail = typeof d === 'string' ? d : Array.isArray(d) ? d.map((x) => x.msg).join(' ; ') : `Refusée par le serveur (${status})`
    await vault.outboxUpdate(op.seq, { ...op, status: 'failed', lastError: detail, failedAt: Date.now() })
    return 'next'
  }
}

export async function retryFailed(seq) {
  const op = (await vault.outboxList()).find((o) => o.seq === seq)
  if (op) await vault.outboxUpdate(seq, { ...op, status: 'pending', lastError: null })
  await syncNow()
}

// Retrait explicite d'une operation refusee (uniquement par l'agent, apres confirmation a l'ecran).
export async function discardFailed(seq) {
  const op = (await vault.outboxList()).find((o) => o.seq === seq)
  if (op && op.status === 'failed') await vault.outboxRemove(seq)
}

// ------------------------------------------------------------------ prechargement des lectures
let warming = false
let lastWarm = 0
export async function warmCache() {
  const role = localStorage.getItem(`${cfg.prefix}role`)
  if (warming || !state.online || !vault.isUnlocked() || !token() || Date.now() - lastWarm < 60000) return
  warming = true
  try {
    for (const path of PREFETCH[role] || []) {
      const body = await fetchRaw(path)
      if (body === undefined) continue
      await vault.cachePut(`GET ${path}`, body)
      const det = PREFETCH_DETAILS[path]
      if (det && Array.isArray(body)) {
        for (const row of body.slice(0, det.max)) {
          const dpath = det.template(row)
          const d = await fetchRaw(dpath)
          if (d !== undefined) await vault.cachePut(`GET ${dpath}`, d)
        }
      }
    }
    lastWarm = Date.now()
  } finally { warming = false }
}

async function fetchRaw(path) {
  try {
    return (await raw.get(path, { headers: { Authorization: `Bearer ${token()}` } })).data
  } catch { return undefined }
}
