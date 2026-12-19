// Electron restaurant workflow driven only through visible controls of the built renderer.
// Launched by tests/restaurant.cjs ui against a guarded disposable API; holds no database settings.
const { app } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
for (const key of Object.keys(process.env)) if (/^POS_(PG_|CONTROL_|RUNTIME_|BOOTSTRAP_|PREPARED|RECOVERY)/.test(key)) delete process.env[key]
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'securestore-restaurant-ui-'))
process.env.POS_DATA_DIR = temp
process.env.NODE_ENV = 'production'
delete process.env.ELECTRON_RENDERER_URL
app.commandLine.appendSwitch('force-device-scale-factor', '1')
const user = process.env.POS_UI_USER, password = process.env.POS_UI_PASSWORD
const root = path.resolve(process.env.POS_UI_EVIDENCE || '../../evidence/phase5/screens')
const deadline = setTimeout(() => { console.error('Restaurant UI timed out'); app.exit(1) }, 100000)
let mainWindow

app.on('browser-window-created', (_e, window) => {
  if (mainWindow) return
  mainWindow = window
  window.webContents.once('did-finish-load', () => run(window).then(() => {
    clearTimeout(deadline); app.quit()
  }, error => { console.error(error); app.exit(1) }))
})

async function run(window) {
  await require('./restaurant-ui-flow.cjs')({
    js:code=>window.webContents.executeJavaScript(code,true),
    resize:(width,height)=>window.setContentSize(width,height),
    screenshot:async()=> (await window.webContents.capturePage()).toPNG(),
    insertCSS:css=>window.webContents.insertCSS(css),
    root,user,password
  })
}

app.on('will-quit', () => { clearTimeout(deadline); fs.rmSync(temp, {recursive: true, force: true}) })
require('../out/main/main.js')
