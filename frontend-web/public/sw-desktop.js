/* Service worker de l'application desktop SpeedSante+ : permet d'OUVRIR l'application sans
 * connexion (ecran, menus, saisie en cours). Il ne met JAMAIS en cache les donnees de
 * l'API (dossiers patients): securite des donnees de sante. Seuls les fichiers de
 * l'application elle-meme (meme origine) sont conserves. */
const CACHE = 'speedsante-shell-v1'

self.addEventListener('install', () => self.skipWaiting())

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
      }).catch(() => caches.match('/desktop.html')),
    )
    return
  }

  // Fichiers versionnes (nom avec empreinte): cache d'abord, ils ne changent jamais.
  if (url.pathname.startsWith('/assets/') || url.pathname === '/desktop-client.js' || url.pathname.startsWith('/images/')) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
        return res
      })),
    )
  }
})
