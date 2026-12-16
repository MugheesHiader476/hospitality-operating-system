require('./guard.cjs')()
// No database settings survive the mandatory identity probe in API mode.
if (process.env.POS_MODE==='api') {
  for (const key of Object.keys(process.env)) if (key.startsWith('POS_CONTROL_')||key==='POS_RUNTIME_PASSWORD'||key.startsWith('POS_PG_') || key==='POS_RECOVERY_DB') delete process.env[key]
}
const secret = require('node:crypto').randomUUID()
const replacement = require('node:crypto').randomUUID()
// Launch the packaged renderer with real preload, IPC, services and a temporary DB.
const { app, dialog } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'securestore-ui-'))
process.env.POS_DATA_DIR = temp
process.env.NODE_ENV = 'production'
delete process.env.ELECTRON_RENDERER_URL
delete process.env.POS_INITIAL_ADMIN_PASSWORD
delete process.env.POS_INITIAL_CASHIER_PASSWORD
const artifactDir = path.join(temp,'artifacts')
const saves = {}
fs.mkdirSync(artifactDir, { recursive: true })
dialog.showSaveDialog = async (...args) => {
  const filePath=path.join(artifactDir,path.basename(args.at(-1).defaultPath))
  saves[path.extname(filePath)]=filePath
  return {canceled:false,filePath}
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
const deadline = setTimeout(() => { console.error('UI smoke timed out'); app.exit(1) }, 90000)
let mainWindow
app.on('browser-window-created', (_event, window) => {
  if (mainWindow) return
  mainWindow = window
  window.webContents.on('did-finish-load', () => run(window).catch(error => {
    console.error(error)
    app.exit(1)
  }))
})
async function run(window) {
  const js = async code => { try { return await window.webContents.executeJavaScript(code, true) } catch (error) { console.error('Failed renderer step'); throw error } }
  const waitFor = async code => {
    for (let i = 0; i < 150; i++) { if (await js(code)) return; await delay(100) }
    throw new Error('UI condition not met')
  }
  const click = async text => {
    await waitFor(`[...document.querySelectorAll('button')].some(b=>!b.disabled && b.textContent.trim()===${JSON.stringify(text)})`)
    return js(`(() => { const b = [...document.querySelectorAll('button')].find(b => !b.disabled && b.textContent.trim() === ${JSON.stringify(text)}); if (!b || b.disabled) throw Error('Button unavailable: ' + ${JSON.stringify(text)}); b.click(); })()`)
  }
  const fill = (index, value) => js(`(() => { const input = document.querySelectorAll('input')[${index}]; if (!input) throw Error('Input missing'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event('input', {bubbles: true})); })()`)
  await waitFor("document.body.innerText.includes('Create admin') || document.body.innerText.includes('Sign in')")
  assert.ok(await js("document.body.innerText.includes('Create admin')"),'Fresh setup required')
  assert.equal(await js('typeof window.require'), 'undefined')
  assert.ok((await js("document.querySelector('meta[http-equiv]').content")).includes("connect-src 'none'"))
  assert.equal(await js('typeof window.process'),'undefined')
  await fill(0, 'admin')
  await fill(1, 'UI Test Administrator')
  await fill(2, secret)
  await fill(3, secret)
  await click('Create admin')
  await waitFor("document.body.innerText.includes('Sign in') && !document.body.innerText.includes('Confirm password')")
  await fill(0, 'admin')
  if(process.env.POS_MODE==='api'){
    const api=process.env.POS_API_URL+'/v1/'
    const auth=await fetch(api+'sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:secret})})
    assert.equal(auth.status,201)
    const headers={'Content-Type':'application/json',Authorization:'Bearer '+auth.headers.get('x-session-token')}
    const result=await fetch(api+'branches/local/outlets',{method:'POST',headers,body:JSON.stringify({
      propertyId:1,code:'SIDE',name:'Second branch',zone:'UTC',locale:'en-PK',contact:'',config:{}})})
    assert.equal(result.status,201)
    await fetch(api+'sessions/current',{method:'DELETE',headers})
  }
  await fill(1, secret)
  await click('Sign in')
  await waitFor("document.body.innerText.includes('Checkout') && document.body.innerText.includes('Products')")
  const created = await js(`(async () => { const c = await window.api.getCategories(); return window.api.createProduct({productName:'UI Test Product',categoryId:c.data[0].categoryId,purchasePrice:25,sellingPrice:50,stockQuantity:10,reorderLevel:2},9999); })()`)
  assert.equal(created.success, true, created.message)
  // Exercise navigation and its data-loading IPC.
  for (const text of ['Products', 'Stock', 'Backups', 'Debts', 'Reports', 'Users', 'Settings', 'My Account', 'Checkout']) {
    await click(text)
    await delay(200)
    assert.ok(!(await js('document.body.innerText')).includes('Something went wrong.'))
  }
  await waitFor("document.body.innerText.includes('UI Test Product')")
  await js(`(() => { const card = [...document.querySelectorAll('button')].find(b => b.textContent.includes('UI Test Product')); if (!card) throw Error('Product card missing'); card.click(); })()`)
  await waitFor("document.body.innerText.includes('Review Bill')")
  // Amount received is a named field in checkout.
  await js(`(() => { const input = [...document.querySelectorAll('input')].find(i => i.placeholder === 'Amount received'); if (!input) throw Error('Payment input missing'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'50'); input.dispatchEvent(new Event('input',{bubbles:true})); })()`)
  await click('Review Bill')
  await waitFor("!!document.querySelector('[role=dialog]')")
  await js(`(() => { const buttons = [...document.querySelectorAll('[role=dialog] button')]; const b = buttons.find(b => /Complete|Confirm|Save Sale/.test(b.textContent)); if (!b) throw Error('Complete sale button missing: ' + buttons.map(b=>b.textContent)); b.click(); })()`)
  await waitFor("document.body.innerText.includes('Purchase receipt')")
  const sales = await js('window.api.getTodaySales()')
  assert.equal(sales.success, true)
  assert.equal(sales.data.length, 1)
  assert.equal(sales.data[0].netTotal, 50)
  assert.equal(sales.data[0].userId, 1)
  assert.equal(sales.data[0].cashierName,'UI Test Administrator')
  assert.equal(await js("document.querySelector('.print-receipt').textContent.includes('UI Test Product')"), true)
  const pdf = await window.webContents.printToPDF({ printBackground: true })
  fs.writeFileSync(path.join(artifactDir, 'receipt.pdf'), pdf)
  assert.ok(pdf.length > 1000)
  console.log('Receipt PDF generated.')
  await click('Close')
  console.log('Checkout controls verified.')
  await click('Users')
  await delay(200)
  await fill(0, 'cashier')
  await fill(1, 'UI Test Cashier')
  await fill(2, secret)
  await click('Create User')
  await waitFor("document.querySelector('tbody').innerText.includes('UI Test Cashier')")
  await click('Deactivate')
  await waitFor("document.querySelector('tbody').innerText.includes('Inactive')")
  await click('Activate')
  await waitFor("!document.querySelector('tbody').innerText.includes('Inactive')")
  const debt = await js(`(async () => {
    const p = (await window.api.getProducts()).data[0];
    return window.api.completeSale({ userId:9999, operationId:crypto.randomUUID(), cartItems:[{productId:p.productId,quantity:1,lineDiscount:0}], paidAmount:10, paymentMethod:'Cash', customerName:'UI Customer', customerFatherName:'Parent', customerPhone:'03001234567' });
  })()`)
  assert.equal(debt.success, true, debt.message)
  await click('Debts')
  await waitFor("document.body.innerText.includes('UI Customer')")
  await js(`(() => { const select = document.querySelector('select:not([aria-label="Business and branch"])'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,String(${debt.customerId})); select.dispatchEvent(new Event('change',{bubbles:true})); })()`)
  await fill(0, '40')
  await click('Record Payment')
  await waitFor("document.body.innerText.includes('Payment recorded')")
  assert.equal((await js('window.api.getCustomerDebts()')).data.length, 0)
  const report = await js("window.api.exportSalesPdf('2020-01-01','2030-12-31')")
  assert.equal(report.success, true, report.message)
  assert.equal(report.data,undefined)
  assert.ok(fs.statSync(saves['.pdf']).size > 1000)
  const extra=await js(`(async()=>window.api.createProduct({productName:'=Test & <special>',categoryId:1,purchasePrice:0,sellingPrice:1,stockQuantity:1,reorderLevel:1},9999))()`)
  assert.ok(extra.success)
  const workbook = await js('window.api.exportDataExcel()')
  assert.equal(workbook.success, true, workbook.message)
  assert.ok(fs.readFileSync(saves['.xls'], 'utf8').includes('UI Test Product'))
  assert.ok(!/PasswordHash|Backup Path|Error Message/i.test(fs.readFileSync(saves['.xls'], 'utf8')))
  const xml=fs.readFileSync(saves['.xls'],'utf8')
  assert.ok(xml.includes('&apos;=Test &amp; &lt;special&gt;'))
  assert.match(xml,/Net Revenue<\/Data><\/Cell>\s*<Cell[^>]*><Data ss:Type="Number">100<\/Data>/)
  const events=(await js('window.api.getAuditLogs()')).data
  for (const code of ['EXPORT_PDF_SAVED','EXPORT_WORKBOOK_SAVED']) assert.ok(events.some(row=>row.action===code && row.userId===1))
  const {execFileSync}=require('node:child_process')
  const pdfText=execFileSync('pdftotext',[saves['.pdf'],'-'],{encoding:'utf8'})
  assert.ok(pdfText.includes('UI Test Product') && pdfText.includes('100.00'))
  const receiptText=execFileSync('pdftotext',[path.join(artifactDir,'receipt.pdf'),'-'],{encoding:'utf8'})
  assert.ok(receiptText.includes('UI Test Product') && receiptText.includes('50.00'))
  console.log('Users, repayment, PDF report and workbook verified.')
  const policy=await js(`(async()=>window.api.updateSettings({... (await window.api.getSettings()).data,
    ShopPhone:'0000000',ShopAddress:'Fixture address',TaxPercent:'10'},9999))()`)
  assert.ok(policy.success,policy.message)
  await click('Checkout')
  await waitFor("document.body.innerText.includes('UI Test Product')")
  await js(`(() => { const card = [...document.querySelectorAll('button')].find(b => b.textContent.includes('UI Test Product')); if (!card) throw Error('Product card missing'); card.click(); })()`)
  await waitFor("document.body.innerText.includes('Review Bill')")
  await js(`document.querySelector('[aria-label="Increase UI Test Product quantity"]').click()`)
  await waitFor(`document.querySelector('[aria-label="Quantity for UI Test Product"]').value==='2'`)
  await js(`(() => { const el=document.querySelector('[aria-label="Discount percent"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'10')
    el.dispatchEvent(new Event('input',{bubbles:true})) })()`)
  await waitFor("document.body.innerText.includes('99.00')")
  // Amount received is a named field in checkout.
  await js(`(() => { const input = [...document.querySelectorAll('input')].find(i => i.placeholder === 'Amount received'); if (!input) throw Error('Payment input missing'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'100'); input.dispatchEvent(new Event('input',{bubbles:true})); })()`)
  await click('Review Bill')
  await waitFor("!!document.querySelector('[role=dialog]')")
  await js(`(() => { const buttons = [...document.querySelectorAll('[role=dialog] button')]; const b = buttons.find(b => /Complete|Confirm|Save Sale/.test(b.textContent)); if (!b) throw Error('Complete sale button missing: ' + buttons.map(b=>b.textContent)); b.click(); })()`)
  await waitFor("document.body.innerText.includes('Purchase receipt')")
  const posted=(await js('window.api.getTodaySales()')).data
  assert.equal(posted.length,3)
  const last=posted.find(row=>row.netTotal===99)
  assert.deepEqual([last.subTotal,last.discountAmount,last.taxAmount,last.paidAmount,last.changeAmount],[100,10,9,100,1])
  const printed=await js("document.querySelector('.print-receipt').textContent")
  for(const part of [last.invoiceNumber,'Discount (10%)','Tax (10%)','99.00','UI Test Administrator']) assert.ok(printed.includes(part),part)
  assert.equal((await js('window.api.searchProducts("UI Test Product")')).data[0].stockQuantity,6)
  await click('Close')
  console.log('PASS two-unit UI sale, discount, tax, change, stock and receipt attribution')
  const backup = await js('window.api.createBackup(9999)')
  assert.equal(backup.success, true, backup.message)
  if(process.env.POS_MODE==='api'){
    await js(`(()=>{const control=document.querySelector('select[aria-label="Business and branch"]');control.value='2';control.dispatchEvent(new Event('change',{bubbles:true}))})()`)
    await waitFor(`document.querySelector('select[aria-label="Business and branch"]')?.value==='2' && !document.body.innerText.includes('UI Test Product')`)
    assert.equal((await js('window.api.getProducts()')).data.length,0)
    assert.equal((await js('window.api.getTodaySales()')).data.length,0)
    assert.equal(await js("!!document.querySelector('.print-receipt')"),false)
    console.log('PASS Electron branch switch removed prior products, sales and receipt')
  }
  await click('My Account')
  await fill(0, secret)
  await fill(1, replacement)
  await fill(2, replacement)
  await click('Change Password')
  await waitFor("document.body.innerText.includes('Password changed successfully')")
  console.log('PASS: Linux window, setup/login, all navigation screens, product selection, checkout, real IPC/PostgreSQL, password change, users, repayment, receipt/report PDF, workbook and backup.')
  for(const file of fs.readdirSync(path.join(temp,'Logs'))) {
    const log=fs.readFileSync(path.join(temp,'Logs',file),'utf8')
    for(const input of [secret,replacement,process.env.POS_PG_PASSWORD,'UI Customer','03001234567'].filter(Boolean)) assert.ok(!log.includes(input),'Unexpected sensitive log field')
  }
  clearTimeout(deadline)
  app.quit()
}
app.on('will-quit', () => { clearTimeout(deadline); fs.rmSync(temp, {recursive:true,force:true}) })
require('../out/main/main.js')
