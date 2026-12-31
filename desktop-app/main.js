/**
 * Application Desktop SpeedSanté+ - shell Electron.
 *
 * IMPORTANT: charge desormais /desktop.html, une application distincte du
 * portail web public (voir frontend-web/desktop.html, AppDesktop.jsx).
 * Ce n'est plus juste "la meme page web dans une fenetre" - le fichier
 * JavaScript charge ici ne contient physiquement pas le code de recherche
 * patient/pharmacie/laboratoire, uniquement les ecrans etablissement et
 * Super Admin, avec un ecran de connexion dedie et une application des
 * roles egalement verifiee cote serveur (voir backend/app/routers/auth.py).
 *
 * MODE HORS LIGNE (perimetre reel):
 * - l'application s'ouvre sans connexion (service worker, voir frontend-web/public/sw-desktop.js)
 *   et affiche un bandeau "hors ligne";
 * - si la page principale est injoignable, offline.html s'affiche et reessaie seule;
 * - les lectures et ecritures de l'etablissement sont conservees dans un coffre local CHIFFRE
 *   (AES-256-GCM, cle protegee par un PIN) et synchronisees au retour du reseau
 *   (voir frontend-web/src/offline/ et docs/HORS_LIGNE.md).
 */
const { app, BrowserWindow, ipcMain, Menu } = require('electron')
const path = require('path')
const fs = require('fs')

const CONFIG_PATH = path.join(app.getPath('userData'), 'establishment-config.json')

function loadConfig() {
  if (fs.existsSync(CONFIG_PATH)) {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'))
  }
  // Par defaut, pointe vers la plateforme en production. Pour du
  // developpement local, cree ce fichier manuellement avec
  // "web_dashboard_url": "http://localhost:5173".
  return { web_dashboard_url: 'https://lgp-saas-medical.vercel.app' }
}

function createWindow() {
  const config = loadConfig()

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'SpeedSanté+ - Espace Établissement',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  })

  // Durcissement: la fenetre ne peut afficher que l'application de l'etablissement. Aucune
  // nouvelle fenetre, aucune navigation vers un site externe, aucune permission navigateur
  // (camera, micro, geolocalisation...) accordee.
  const appOrigin = new URL(config.web_dashboard_url).origin
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== appOrigin && !url.startsWith('file://')) event.preventDefault()
  })
  win.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))

  win.loadURL(`${config.web_dashboard_url}/desktop.html`)

  // Hors ligne / serveur injoignable: page locale (fournie avec l'application, donc toujours
  // disponible) qui reessaie toute seule toutes les 8 secondes et recharge l'application
  // des que la connexion revient. Seuls les echecs de la page principale comptent.
  let retryTimer = null
  win.webContents.on('did-fail-load', (_event, errorCode, _desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return // -3 = chargement annule volontairement
    win.loadFile(path.join(__dirname, 'offline.html'))
    clearTimeout(retryTimer)
    retryTimer = setTimeout(() => { if (!win.isDestroyed()) win.loadURL(`${config.web_dashboard_url}/desktop.html`) }, 8000)
  })
  win.on('closed', () => clearTimeout(retryTimer))

  // CORRECTIF (bug reel rencontre en test): contrairement a un navigateur
  // classique, une BrowserWindow Electron nue n'a AUCUN raccourci
  // Ctrl+Shift+R cable par defaut - ce raccourci ne faisait donc
  // strictement rien avant ce correctif, ce qui a cause de la confusion
  // en test (contenu perimee du cache malgre un "rechargement force" qui
  // n'en etait pas un). On cable ici un vrai rechargement qui ignore le
  // cache, plus un raccourci clavier standard pour y acceder facilement.
  const menu = Menu.buildFromTemplate([
    {
      label: 'Affichage',
      submenu: [
        {
          label: 'Recharger (ignorer le cache)',
          accelerator: 'CmdOrCtrl+Shift+R',
          click: () => win.webContents.reloadIgnoringCache(),
        },
        {
          label: 'Recharger',
          accelerator: 'CmdOrCtrl+R',
          click: () => win.webContents.reload(),
        },
        {
          label: 'Outils de développement',
          accelerator: 'CmdOrCtrl+Shift+I',
          click: () => win.webContents.toggleDevTools(),
        },
      ],
    },
  ])
  Menu.setApplicationMenu(menu)
}

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

ipcMain.handle('get-establishment-config', () => loadConfig())
