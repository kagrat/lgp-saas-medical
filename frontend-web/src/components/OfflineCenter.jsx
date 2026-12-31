import { useEffect, useState, useCallback } from 'react'
import { WifiOff, Wifi, Lock, RefreshCw, ShieldCheck, AlertTriangle } from 'lucide-react'
import api, { getErrorMessage } from '../api/client'
import * as vault from '../offline/vault'
import * as engine from '../offline/engine'

const PREFIX = 'lgp_desktop_'
const fmtTime = (ts) => new Date(ts).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const mins = (ms) => Math.max(1, Math.ceil(ms / 60000))

/**
 * Centre hors ligne du poste: ecran de code PIN (creation / deblocage / secours), pastille d'etat et
 * panneau de la file d'attente. Le verrouillage automatique masque l'application derriere le PIN.
 */
export default function OfflineCenter() {
  const [s, setS] = useState(engine.getState())
  const [info, setInfo] = useState({ exists: false, locked: true })
  const [loggedIn, setLoggedIn] = useState(!!localStorage.getItem(`${PREFIX}token`))
  const [open, setOpen] = useState(false)
  const [skipped, setSkipped] = useState(!!sessionStorage.getItem('lgp_offline_skip'))
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState('main') // main | recover

  const reload = useCallback(async () => {
    setInfo(await vault.vaultInfo())
    engine.refresh()
  }, [])

  useEffect(() => engine.subscribe(setS), [])
  useEffect(() => vault.onVaultChange(reload), [reload])
  useEffect(() => {
    const t = setInterval(() => {
      const logged = !!localStorage.getItem(`${PREFIX}token`)
      setLoggedIn(logged)
      const uid = localStorage.getItem(`${PREFIX}user_id`)
      if (logged && uid && vault.currentUser() !== uid) vault.selectUser(uid).then(reload)
      if (!logged && vault.currentUser()) vault.selectUser(null).then(reload)
    }, 700)
    return () => clearInterval(t)
  }, [reload])
  useEffect(() => { // compte a rebours du delai apres des PIN faux
    if (!info.waitMs) return undefined
    const t = setTimeout(reload, Math.min(info.waitMs, 1000))
    return () => clearTimeout(t)
  }, [info.waitMs, reload])

  if (!loggedIn) return null

  const needsCreate = info.ready && !info.exists && !skipped
  const needsUnlock = info.ready && info.exists && info.locked
  const gate = needsCreate || needsUnlock

  async function create(e) {
    e.preventDefault(); setMsg('')
    if (pin !== pin2) { setMsg('Les deux codes ne sont pas identiques.'); return }
    if (!s.online) { setMsg('La première activation demande une connexion internet.'); return }
    setBusy(true)
    try {
      const { data } = await api.get('/offline/recovery-secret')
      await vault.createVault(pin, data.secret)
      setPin(''); setPin2('')
    } catch (err) { setMsg(getErrorMessage(err, 'Activation impossible.')) }
    finally { setBusy(false); reload() }
  }

  async function doUnlock(e) {
    e.preventDefault(); setMsg(''); setBusy(true)
    const r = await vault.unlock(pin)
    setBusy(false); setPin('')
    if (!r.ok) {
      if (r.reason === 'wrong') setMsg(`Code incorrect. ${r.remaining} essai(s) avant un délai d'attente.`)
      else if (r.reason === 'wait') setMsg(`Trop d'essais. Réessayez dans ${mins(r.waitMs)} min.`)
      else if (r.reason === 'hard') setMsg('Coffre verrouillé. Vos données sont conservées : utilisez « Code oublié » avec une connexion internet.')
      else if (r.reason === 'format') setMsg('Le code contient 6 chiffres.')
    }
    reload()
  }

  async function recover(e) {
    e.preventDefault(); setMsg('')
    if (pin !== pin2) { setMsg('Les deux codes ne sont pas identiques.'); return }
    if (!s.online) { setMsg('Le déblocage demande une connexion internet (vos données restent intactes).'); return }
    setBusy(true)
    try {
      const { data } = await api.get('/offline/recovery-secret')
      await vault.resetPinWithRecovery(data.secret, pin)
      setPin(''); setPin2(''); setMode('main')
    } catch (err) { setMsg(getErrorMessage(err, 'Déblocage impossible.')) }
    finally { setBusy(false); reload() }
  }

  const inputCls = 'w-full rounded-lg border border-forest-100 px-3 py-2 text-center tracking-[0.5em] text-lg'
  const chipTone = !s.online ? 'bg-amber-500 text-forest-900' : s.failed ? 'bg-clay-500 text-white' : s.pending ? 'bg-primary-700 text-white' : 'bg-forest-900/80 text-white'

  return (
    <>
      {gate && (
        <div role="dialog" aria-modal="true" aria-label="Mode hors ligne"
          className="fixed inset-0 z-[200] flex items-center justify-center bg-forest-900/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center gap-2 mb-2 text-forest-900">
              {needsCreate ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
              <h2 className="font-display text-lg font-semibold">
                {needsCreate ? 'Activer le mode hors ligne' : mode === 'recover' ? 'Code oublié' : 'Poste verrouillé'}
              </h2>
            </div>
            {needsCreate && (
              <form onSubmit={create}>
                <p className="text-sm text-forest-700 mb-3">Choisissez un code PIN à 6 chiffres. Il protège les données conservées sur ce poste pendant les coupures d'internet (chiffrées).</p>
                <input inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="••••••" aria-label="Code PIN" className={`${inputCls} mb-2`} />
                <input inputMode="numeric" autoComplete="off" maxLength={6} value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} placeholder="Confirmer" aria-label="Confirmer le code PIN" className={`${inputCls} mb-3`} />
                {msg && <p role="alert" className="text-clay-600 text-sm mb-2">{msg}</p>}
                <button disabled={busy || pin.length !== 6} className="w-full rounded-full bg-[var(--portal-accent,#1f6f5c)] text-white py-2 font-semibold disabled:opacity-50">{busy ? 'Activation…' : 'Activer'}</button>
                <button type="button" onClick={() => { sessionStorage.setItem('lgp_offline_skip', '1'); setSkipped(true) }} className="w-full text-sm text-forest-700 mt-2 underline">Plus tard (indisponible en cas de coupure)</button>
              </form>
            )}
            {needsUnlock && mode === 'main' && (
              <form onSubmit={doUnlock}>
                <p className="text-sm text-forest-700 mb-3">Saisissez votre code PIN pour reprendre.</p>
                <input autoFocus inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="••••••" aria-label="Code PIN" disabled={info.hardLocked || info.waitMs > 0} className={`${inputCls} mb-3`} />
                {(msg || info.waitMs > 0 || info.hardLocked) && (
                  <p role="alert" className="text-clay-600 text-sm mb-2">
                    {info.hardLocked ? 'Coffre verrouillé. Vos données sont conservées : utilisez « Code oublié » avec une connexion internet.'
                      : info.waitMs > 0 ? `Trop d'essais. Réessayez dans ${mins(info.waitMs)} min.` : msg}
                  </p>
                )}
                <button disabled={busy || pin.length !== 6 || info.hardLocked || info.waitMs > 0} className="w-full rounded-full bg-[var(--portal-accent,#1f6f5c)] text-white py-2 font-semibold disabled:opacity-50">Déverrouiller</button>
                <button type="button" onClick={() => { setMode('recover'); setMsg(''); setPin('') }} className="w-full text-sm text-forest-700 mt-2 underline">Code oublié</button>
              </form>
            )}
            {needsUnlock && mode === 'recover' && (
              <form onSubmit={recover}>
                <p className="text-sm text-forest-700 mb-3">Avec une connexion internet, choisissez un nouveau code. Rien n'est effacé : les opérations en attente sont conservées.</p>
                <input inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="Nouveau code" aria-label="Nouveau code PIN" className={`${inputCls} mb-2`} />
                <input inputMode="numeric" autoComplete="off" maxLength={6} value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} placeholder="Confirmer" aria-label="Confirmer le nouveau code" className={`${inputCls} mb-3`} />
                {msg && <p role="alert" className="text-clay-600 text-sm mb-2">{msg}</p>}
                <button disabled={busy || pin.length !== 6} className="w-full rounded-full bg-[var(--portal-accent,#1f6f5c)] text-white py-2 font-semibold disabled:opacity-50">Enregistrer le nouveau code</button>
                <button type="button" onClick={() => { setMode('main'); setMsg(''); setPin(''); setPin2('') }} className="w-full text-sm text-forest-700 mt-2 underline">Retour</button>
              </form>
            )}
          </div>
        </div>
      )}

      <div className="fixed bottom-4 left-4 z-[150]">
        <button onClick={() => { setOpen((v) => !v); engine.refresh() }} aria-label="État de la connexion et des données en attente"
          className={`rounded-full px-4 py-2 text-xs font-semibold shadow-lg flex items-center gap-2 ${chipTone}`}>
          {s.online ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
          {s.online ? 'En ligne' : 'Hors ligne'}
          {s.pending > 0 && <span>· {s.pending} à envoyer</span>}
          {s.failed > 0 && <span>· {s.failed} à traiter</span>}
        </button>
        {open && (
          <div className="absolute bottom-12 left-0 w-96 max-h-[70vh] overflow-auto rounded-2xl bg-white border border-forest-100 shadow-xl p-4 text-sm text-forest-900">
            <p className="font-semibold mb-1">{s.online ? 'Connecté au serveur' : 'Pas de connexion internet'}</p>
            <p className="text-xs text-forest-700 mb-3">
              {info.exists ? 'Mode hors ligne activé (données chiffrées sur ce poste).' : 'Mode hors ligne non activé.'}
              {s.lastSync ? ` Dernier envoi : ${fmtTime(s.lastSync)}.` : ''}
            </p>
            {s.needsLogin && <p role="alert" className="text-clay-600 text-xs mb-2">Votre session a expiré : reconnectez-vous, vos opérations en attente seront alors envoyées.</p>}
            {s.servedFromCacheAt && !s.online && <p className="text-xs text-forest-700 mb-2">Données affichées : état du {fmtTime(s.servedFromCacheAt)}.</p>}
            <div className="flex gap-2 mb-3">
              <button onClick={() => engine.syncNow()} disabled={!s.online || s.syncing} className="rounded-full border border-forest-300 px-3 py-1 text-xs flex items-center gap-1 disabled:opacity-50"><RefreshCw className="w-3 h-3" />{s.syncing ? 'Envoi…' : 'Synchroniser'}</button>
              {info.exists && !info.locked && <button onClick={() => vault.lock()} className="rounded-full border border-forest-300 px-3 py-1 text-xs flex items-center gap-1"><Lock className="w-3 h-3" />Verrouiller</button>}
            </div>
            {s.ops.length === 0 && <p className="text-xs text-forest-700">Aucune opération en attente.</p>}
            <ul className="space-y-2">
              {s.ops.map((o) => (
                <li key={o.seq} className={`rounded-lg border p-2 ${o.status === 'failed' ? 'border-clay-500/50 bg-clay-50' : 'border-forest-100'}`}>
                  <p className="font-medium">{o.label}</p>
                  <p className="text-xs text-forest-700">{fmtTime(o.createdAt)} · {o.status === 'failed' ? 'refusée' : 'en attente'}</p>
                  {o.status === 'failed' && (
                    <>
                      <p className="text-xs text-clay-600 flex gap-1 mt-1"><AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />{o.lastError}</p>
                      <div className="flex gap-2 mt-1">
                        <button onClick={() => engine.retryFailed(o.seq)} className="text-xs underline">Réessayer</button>
                        <button onClick={() => { if (window.confirm('Retirer cette opération refusée ? Elle ne sera jamais envoyée.')) engine.discardFailed(o.seq) }} className="text-xs underline text-clay-600">Retirer</button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </>
  )
}
