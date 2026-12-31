/* Service worker de l'application desktop SpeedSante+ : permet d'OUVRIR l'application sans
 * connexion (ecran, menus, saisie en cours). Il ne met JAMAIS en cache les donnees de
 * l'API (dossiers patients): securite des donnees de sante. Seuls les fichiers de
 * l'application elle-meme (meme origine) sont conserves. */
const CACHE = 'speedsante-shell-v1'

// Installation: on charge TOUT de suite la page et ses fichiers (ils ont ete telecharges avant que le
// service worker existe, donc il ne les a pas vus passer). Echec silencieux: l'application reste utilisable en ligne.
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE)
      const res = await fetch('/desktop.html', { cache: 'reload' })
      if (!res.ok) return
      const html = await res.clone().text()
      await cache.put('/desktop.html', res)
      const assets = [...new Set([...html.matchAll(/(?:src|href)="(\/(?:assets\/|desktop-client\.js)[^"]*)"/g)].map((m) => m[1]))]
      await Promise.all(assets.map((a) => cache.add(a).catch(() => {})))
    } catch { /* hors ligne a l'installation */ }
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return // API Railway, polices externes: jamais interceptes

  // Page de l'application: reseau d'abord (toujours la derniere version), cache en secours.
  if (req.mode === 'navigate' && url.pathname === '/desktop.html') {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/desktop.html', copy)) }
        return res
      }).catch(() => caches.match('/desktop.html', { ignoreVary: true })),
    )
    return
  }

  // Fichiers versionnes (nom avec empreinte): cache d'abord, ils ne changent jamais.
  if (url.pathname.startsWith('/assets/') || url.pathname === '/desktop-client.js' || url.pathname.startsWith('/images/')) {
    event.respondWith(
      caches.match(req, { ignoreVary: true }).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
        return res
      })),
    )
  }
})
