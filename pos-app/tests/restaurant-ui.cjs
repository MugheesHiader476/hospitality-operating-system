// Electron restaurant workflow driven only through visible controls of the built renderer.
// Launched by tests/restaurant.cjs ui against a guarded disposable API; holds no database settings.
const { app } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
for (const key of Object.keys(process.env)) if (/^POS_(PG_|CONTROL_|RUNTIME_|BOOTSTRAP_|PREPARED|RECOVERY)/.test(key)) delete process.env[key]
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'securestore-restaurant-ui-'))
process.env.POS_DATA_DIR = temp
process.env.NODE_ENV = 'production'
delete process.env.ELECTRON_RENDERER_URL
app.commandLine.appendSwitch('force-device-scale-factor', '1')
const user = process.env.POS_UI_USER, password = process.env.POS_UI_PASSWORD
const root = path.resolve('../../evidence/phase5/screens')
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
const deadline = setTimeout(() => { console.error('Restaurant UI timed out'); app.exit(1) }, 100000)
const step = label => console.log('UI ' + new Date().toISOString().slice(11, 23) + ' ' + label)
const report = {views: [], accessibility: [], timings: {}}
let mainWindow

app.on('browser-window-created', (_e, window) => {
  if (mainWindow) return
  mainWindow = window
  window.webContents.once('did-finish-load', () => run(window).then(() => {
    clearTimeout(deadline); app.quit()
  }, error => { console.error(error); app.exit(1) }))
})

async function run(window) {
  const js = code => window.webContents.executeJavaScript(code, true)
  const waitFor = async (code, what = code) => {
    for (let i = 0; i < 120; i++) { if (await js(code)) return; await delay(100) }
    const alert = await js("[...document.querySelectorAll('[role=alert]')].map(a=>a.textContent).join(' | ')")
    throw Error('UI condition not met: ' + what.slice(0, 140) + (alert ? ' · alert: ' + alert : ''))
  }
  const press = async (text, scope = 'document') => {
    const find = `[...${scope}.querySelectorAll('button')].find(b=>!b.disabled&&b.textContent.trim()===${JSON.stringify(text)})`
    await waitFor('!!' + find, 'button ' + text)
    await js(find + '.click()')
  }
  const dialog = "document.querySelector('dialog[open]:last-of-type')"
  const fillLabel = (label, value) => js(`(()=>{const l=[...${dialog}.querySelectorAll('label')].find(l=>l.textContent.trim().startsWith(${JSON.stringify(label)}));
    const el=l.control||document.getElementById(l.htmlFor);const proto=el.tagName==='SELECT'?HTMLSelectElement:HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype,'value').set.call(el,${JSON.stringify(String(value))});
    el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))})()`)
  const nav = async label => {
    await js(`document.querySelector('nav[aria-label=Workspace] button[aria-label=${JSON.stringify(label)}]').click()`)
    await waitFor(`document.querySelector('.titlebar h1')?.textContent===${JSON.stringify(label)}`, 'screen ' + label)
  }
  const capture = async (name, size = {width: 1280, height: 800}) => {
    if (size.width !== 1280) { window.setContentSize(size.width, size.height); await delay(250) }
    const modal = await js('!!document.querySelector("dialog[open]")')
    for (const theme of ['dark', 'light']) {
      if (modal) await js(`document.documentElement.dataset.theme='${theme}'`)
      else await js(`document.querySelector('button[aria-label="${theme} theme"]').click()`)
      await waitFor(`document.documentElement.dataset.theme==='${theme}'`)
      await delay(120)
      const image = await window.webContents.capturePage()
      fs.mkdirSync(path.join(root, theme), {recursive: true})
      fs.writeFileSync(path.join(root, theme, name + '.png'), image.toPNG())
      const issues = await js(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})
        .then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,count:v.nodes.length,targets:v.nodes.slice(0,3).map(n=>n.target.join(' '))})))`)
      report.views.push(theme + '/' + name)
      report.accessibility.push({name, theme, viewport: size.width + 'x' + size.height, issues})
    }
    if (size.width !== 1280) { window.setContentSize(1280, 800); await delay(250) }
  }

  await waitFor("document.body.innerText.includes('Sign in')")
  await js(fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8') + ';void 0')
  await window.webContents.insertCSS('*{animation:none!important;transition:none!important}')
  await js(`(()=>{const i=document.querySelectorAll('input');for(const [el,v] of [[i[0],${JSON.stringify(user)}],[i[1],${JSON.stringify(password)}]]){
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}))}})()`)
  await press('Sign in')
  await waitFor("!!document.querySelector('nav[aria-label=Workspace] button[aria-label=\"Service floor\"]')", 'restaurant navigation')
  for (const label of ['Service floor', 'Kitchen', 'Menu', 'Ingredients', 'Restaurant'])
    assert.ok(await js(`!!document.querySelector('nav[aria-label=Workspace] button[aria-label=${JSON.stringify(label)}]')`), label)
  const started = performance.now()

  step('seat walk-in at a ready table')
  await nav('Service floor')
  await waitFor("[...document.querySelectorAll('.rest-tables button')].some(b=>b.textContent.includes('Window')&&b.textContent.includes('Ready'))")
  await capture('service-empty')
  await capture('service-tablet', {width: 1024, height: 768})
  await js("[...document.querySelectorAll('.rest-tables button')].find(b=>b.textContent.includes('Window')).click()")
  await waitFor(dialog + "?.textContent.includes('Open a party')")
  await fillLabel('Guests', 3)
  await press('Open', dialog)
  await waitFor("document.querySelector('.rest-session h2')?.textContent==='3 guests'", 'party opened')

  step('compose order with required modifier')
  await press('New order')
  await waitFor(dialog + "?.textContent.includes('Flatbread')")
  await js(`[...${dialog}.querySelectorAll('.rest-menu button')].find(b=>b.textContent.includes('Flatbread')).click()`)
  await waitFor(dialog + "?.textContent.includes('Side')", 'modifier dialog')
  assert.ok(await js(`[...${dialog}.querySelectorAll('button[type=submit]')].pop().disabled`), 'Required modifier must block add')
  await js(`${dialog}.querySelector('input[type=radio]').click()`)
  await press('Add', dialog)
  await waitFor(dialog + "?.textContent.includes('Crust')")
  await capture('order-composer')
  await press('Save draft order', dialog)
  await waitFor("document.body.innerText.includes('Draft, not sent')")
  await press('Send to kitchen')
  await waitFor("document.body.innerText.includes('Sent to kitchen')")
  await capture('service-ordered')

  step('kitchen display stages')
  await nav('Kitchen')
  await waitFor("document.querySelectorAll('.rest-tickets>li').length===1")
  await capture('kitchen-new')
  for (const [button, status] of [['Accept', 'Accepted'], ['Start', 'Preparing'], ['Ready', 'Ready']]) {
    await press(button)
    await waitFor(`document.querySelector('.rest-tickets .rest-status')?.textContent===${JSON.stringify(status)}`, 'kitchen ' + status)
  }

  step('collect, serve, bill and pay')
  await nav('Service floor')
  await js("[...document.querySelectorAll('.rest-sessions button')].find(b=>b.textContent.includes('Window')).click()")
  await press('Collected')
  await press('Served')
  await waitFor("[...document.querySelectorAll('.rest-order .rest-status')].some(s=>s.textContent==='Served')")
  await js("[...document.querySelectorAll('[role=tab]')].find(t=>t.textContent==='Bills').click()")
  await press('Bill all served items')
  await waitFor("document.body.innerText.includes('Unpaid')", 'bill issued')
  const due = await js("[...document.querySelectorAll('.rest-bill dt')].find(d=>d.textContent==='Due').nextElementSibling.textContent")
  await capture('bill-unpaid')
  await press('Take cash')
  await waitFor(dialog + "?.textContent.includes('Cash received')")
  await fillLabel('Cash received', 500)
  await capture('payment')
  await press('Record cash', dialog)
  await waitFor("document.body.innerText.includes('Settled')", 'bill settled')

  step('departure, closure and cleaning')
  await js("[...document.querySelectorAll('[role=tab]')].find(t=>t.textContent==='Orders').click()")
  await press('Record departure')
  await press('Guests have left', dialog)
  await waitFor("document.body.innerText.includes('Close session')")
  await press('Close session')
  await press('Close', dialog)
  await waitFor("[...document.querySelectorAll('.rest-tables button')].some(b=>b.textContent.includes('Window')&&b.textContent.includes('Needs cleaning'))", 'table dirty')
  await capture('service-cleaning')
  await press('Start cleaning')
  await waitFor("[...document.querySelectorAll('.rest-tables button')].some(b=>b.textContent.includes('Window')&&b.textContent.includes('Cleaning'))")
  await press('Mark ready')
  await waitFor("[...document.querySelectorAll('.rest-tables button')].some(b=>b.textContent.includes('Window')&&b.textContent.includes('Ready'))", 'table ready')
  report.timings.lifecycleMs = Math.round(performance.now() - started)

  step('management screens')
  await nav('Menu')
  await waitFor("document.body.innerText.includes('Flatbread') && document.body.innerText.includes('Hearth')")
  await capture('menu')
  await nav('Ingredients')
  await waitFor("[...document.querySelectorAll('.rest-manage tbody th')].some(t=>t.textContent.includes('Flour'))")
  assert.ok(await js("document.body.innerText.includes('consume')"), 'Consumption movement listed')
  await capture('ingredients')
  await nav('Restaurant')
  await waitFor("document.querySelectorAll('.rest-metrics .metric').length>0")
  const collected = await js("[...document.querySelectorAll('.rest-metrics .metric')].find(m=>m.textContent.startsWith('Collected (all time)')).querySelector('strong').textContent")
  await capture('restaurant-report')
  report.billDue = due
  report.collected = collected
  fs.writeFileSync(path.join(root, 'observations.json'), JSON.stringify(report, null, 2))
  const serious = report.accessibility.flatMap(a => a.issues.filter(i => ['serious', 'critical'].includes(i.impact)).map(i => a.theme + '/' + a.name + ':' + i.id))
  console.log('RESTAURANT_UI ' + JSON.stringify({views: report.views.length, seriousIssues: serious.length, lifecycleMs: report.timings.lifecycleMs, due, collected}))
  if (serious.length) console.log('A11Y ' + [...new Set(serious)].join(', '))
  console.log('PASS Electron restaurant lifecycle through visible controls: seat, modifiers, kitchen, delivery, bill, cash, departure, cleaning')
}
app.on('will-quit', () => { clearTimeout(deadline); fs.rmSync(temp, {recursive: true, force: true}) })
require('../out/main/main.js')
