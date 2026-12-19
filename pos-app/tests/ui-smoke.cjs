require('./guard.cjs')()
// No database settings survive the mandatory identity probe in API mode.
if (process.env.POS_MODE==='api') {
  for (const key of Object.keys(process.env)) if (key.startsWith('POS_CONTROL_')||key==='POS_RUNTIME_PASSWORD'||key.startsWith('POS_PG_') || key==='POS_RECOVERY_DB') delete process.env[key]
}
// Supervisor-generated bootstrap value for a second synthetic business. Never sent to the renderer.
const provisioning=process.env.POS_BOOTSTRAP_SECRET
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
const deadline = setTimeout(() => { console.error('UI smoke timed out'); app.exit(1) }, process.env.POS_VISUAL==='1'?125000:90000)
if(process.env.POS_VISUAL==='1')app.commandLine.appendSwitch('force-device-scale-factor','1')
const boot=performance.now()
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
    throw new Error('UI condition not met '+code.slice(0,120))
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
  const started=Math.round(performance.now()-boot)
  const desktop=process.env.POS_MODE==='api'
  const visual=desktop&&process.env.POS_VISUAL==='1'
  const root=path.resolve(process.env.POS_UI_EVIDENCE || '../../evidence/phase4/after')
  const metrics={startupToSetupMs:started,nav:[],views:[],accessibility:[],layouts:[]}
  if(visual){
    fs.mkdirSync(root,{recursive:true})
    await js(fs.readFileSync(require.resolve('axe-core/axe.min.js'),'utf8')+';void 0')
    await window.webContents.insertCSS('*{animation:none!important;transition:none!important}')
    await js('document.fonts.ready.then(()=>true)')
  }
  const record=()=>fs.writeFileSync(path.join(root,'observations.json'),JSON.stringify(metrics,null,2))
  const capture=async name=>{
    if(!visual)return
    const modal=await js('!!document.querySelector("dialog[open],[role=dialog]")')
    for(const theme of ['dark','light','dark']){
      if(modal)await js(`document.documentElement.dataset.theme='${theme}'`)
      else await js(`document.querySelector('button[aria-label="${theme} theme"]').click()`)
      await waitFor(`document.documentElement.dataset.theme==='${theme}'`)
      if(metrics.views.includes(theme+'/'+name))continue
      const folder=path.join(root,theme)
      fs.mkdirSync(folder,{recursive:true})
      await delay(130)
      const img=await window.webContents.capturePage({x:0,y:0,width:1280,height:800})
      assert.ok(img.getSize().width>=1024)
      fs.writeFileSync(path.join(folder,name+'.png'),img.toPNG())
      metrics.views.push(theme+'/'+name)
      const issues=await js(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,count:v.nodes.length,targets:v.nodes.slice(0,3).map(n=>n.target.join(' ')),detail:v.nodes[0].failureSummary?.slice(0,220)})))`)
      metrics.accessibility.push({name,theme,issues})
      record()
    }
  }
  const screen=async label=>{
    const t=performance.now()
    await click(label)
    await waitFor(`document.querySelector('nav [aria-current]')?.textContent.trim()==='${label}'`)
    await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
    metrics.nav.push({label,ms:Math.round(performance.now()-t)})
    await delay(190)
  }
  window.setContentSize(1280,800)
  await capture('setup')
  if(visual){
    await js(`document.querySelector('[aria-label="system theme"]').click()`)
    assert.equal(await js("localStorage.getItem('securestore.appearance')"),'system')
    await js(`document.querySelector('[aria-label="dark theme"]').click()`)
  }
  await fill(0, 'admin')
  await fill(1, 'UI Test Administrator')
  await fill(2, secret)
  await fill(3, secret)
  await click('Create admin')
  await waitFor("document.body.innerText.includes('Sign in') && !document.body.innerText.includes('Confirm password')")
  await fill(0, 'admin')
  await capture('login')
  if(visual){
    await fill(1,'incorrect-fixture')
    await click('Sign in')
    await waitFor("!!document.querySelector('[role=alert]')")
    await fill(1,'')
    await capture('login-error')
  }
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
    await screen(text)
    await capture(text.replaceAll(' ','-').toLowerCase())
    assert.ok(!(await js('document.body.innerText')).includes('Something went wrong.'))
  }
  await waitFor("document.body.innerText.includes('UI Test Product')")
  await js(`(() => { const card = [...document.querySelectorAll('button')].find(b => b.textContent.includes('UI Test Product')); if (!card) throw Error('Product card missing'); card.click(); })()`)
  await waitFor("document.body.innerText.includes('Review Bill')")
  if(visual){
    await click('Review Bill')
    await waitFor("document.body.innerText.includes('Enter a valid amount')")
    await capture('payment-error')
    await js(`(()=>{const input=document.querySelector('[placeholder="Amount received"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'10');input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
    await click('Review Bill')
    await waitFor("!!document.querySelector('[aria-label=\"Customer name\"]')")
    await capture('partial')
    window.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'})
    await waitFor("!document.querySelector('[role=dialog]')")
    assert.equal((await js('window.api.getTodaySales()')).data.length,0)
  }
  // Amount received is a named field in checkout.
  await js(`(() => { const input = [...document.querySelectorAll('input')].find(i => i.placeholder === 'Amount received'); if (!input) throw Error('Payment input missing'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'50'); input.dispatchEvent(new Event('input',{bubbles:true})); })()`)
  await capture('cart')
  await click('Review Bill')
  await waitFor("!!document.querySelector('[role=dialog]')")
  await capture('review')
  assert.ok(await js("!!document.activeElement.closest('[role=dialog]')"))
  const checkoutStart=performance.now()
  await js(`(() => { const buttons = [...document.querySelectorAll('[role=dialog] button')]; const b = buttons.find(b => /Complete|Confirm|Save Sale/.test(b.textContent)); if (!b) throw Error('Complete sale button missing: ' + buttons.map(b=>b.textContent)); b.click(); })()`)
  await waitFor("document.body.innerText.includes('Purchase receipt')")
  metrics.checkoutMs=Math.round(performance.now()-checkoutStart)
  const sales = await js('window.api.getTodaySales()')
  assert.equal(sales.success, true)
  assert.equal(sales.data.length, 1)
  assert.equal(sales.data[0].netTotal, 50)
  assert.equal(sales.data[0].userId, 1)
  assert.equal(sales.data[0].cashierName,'UI Test Administrator')
  assert.equal(await js("document.querySelector('.print-receipt').textContent.includes('UI Test Product')"), true)
  await delay(200)
  await capture('receipt')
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
  await capture('change-access')
  await click('Confirm access')
  await waitFor("document.querySelector('tbody').innerText.includes('Inactive')")
  await click('Activate')
  await click('Confirm access')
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
  await capture('repayment')
  await click('Confirm payment')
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
    await screen('Products')
    await fill(2,'House coffee')
    await fill(4,'20');await fill(5,'90');await fill(6,'25')
    await click('Save')
    await waitFor("document.querySelector('tbody').textContent.includes('House coffee')")
    assert.equal((await js(`window.api.searchProducts('House coffee')`)).data[0].stockQuantity,25)
    await screen('Overview')
    await waitFor("!!document.querySelector('.score')")
    await capture('overview')
    for(const [view,sub] of [['Business',['Properties','Branches']],['Devices',[]],['Access',['Roles']],['Audit',[]],['Reports',[]]]){
      await screen(view)
      await capture(view.toLowerCase()+'-active')
      for(const item of sub){
        await click(item)
        await delay(200)
        await capture(item.toLowerCase())
        if(item==='Roles'){
          await fill(1,'Service clerk')
          await js(`document.querySelector('.editor input[type=checkbox]').click()`)
          await click('Save role');await click('Confirm changes')
          await waitFor(`document.querySelector('tbody')?.textContent.includes('Service clerk')`)
          const roles=await js("window.api.workspace('ACCESS_ROLES')")
          assert.ok(roles.data.some(r=>r.name==='Service clerk'&&r.grants.includes('products.view')))
        }
      }
    }
    const chartStart=performance.now()
    await js("document.querySelector('section details summary').click()")
    await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
    metrics.chartMs=Math.round(performance.now()-chartStart)
    await capture('sales-chart')
    await click('Sales Data')
    await waitFor("!!document.querySelector('tbody button.link')")
    await js("document.querySelector('tbody button.link').click()")
    await waitFor("!!document.querySelector('dialog tbody td')")
    await capture('payments')
    await js("document.querySelector('dialog button').click()")
    await screen('Stock')
    await js(`(()=>{const el=document.querySelector('[aria-label="Stock product"]');el.selectedIndex=1;el.dispatchEvent(new Event('change',{bubbles:true}))})()`)
    const adjusted=await js(`document.querySelector('[aria-label="Stock product"]').value`)
    const stock=async()=>Number((await js('window.api.getStockProducts()')).data.find(p=>p.productId===Number(adjusted)).stockQuantity)
    const before=await stock()
    await fill(1,'2')
    await js(`(()=>{const el=document.querySelector('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'Stocktake');el.dispatchEvent(new Event('input',{bubbles:true}))})()`)
    await click('Apply Adjustment')
    await waitFor("document.querySelector('textarea').value===''")
    assert.equal(await stock(),before+2)
    console.log('PASS UI product creation, role creation and stock adjustment')
    await click('View history')
    await capture('stock-history')
    await js(`document.querySelector('dialog [aria-label="Dismiss"]').click()`)
    if(visual){
      const populated=await js(`(async()=>{
        const cats=(await window.api.getCategories()).data
        for(const [i,name] of ['Citrus soda','Olive oil','House blend','Mint tea','Pressed juice','Maple syrup','Brown sugar','Sourdough','Dark roast'].entries()){
          const result=await window.api.createProduct({productName:name,categoryId:cats[i%3].categoryId,purchasePrice:12,sellingPrice:50+i*12,stockQuantity:15+i,reorderLevel:4},1)
          if(!result.success)return false
        }
        return true
      })()`)
      assert.ok(populated)
    }
    await screen('Checkout')
    if(visual){
      await waitFor("document.querySelectorAll('.listings button').length>=12")
      await capture('catalogue')
      await js("window.dispatchEvent(new KeyboardEvent('keydown',{key:'F2'}))")
      assert.equal(await js("document.activeElement.getAttribute('aria-label')"),'Search products')
      app.getAppMetrics()
      const searchTime=performance.now()
      await fill(0,'UI Test')
      await waitFor("!!document.querySelector('.finder button')")
      metrics.searchMs=Math.round(performance.now()-searchTime)
      await capture('search')
      await fill(0,'')
      window.setMinimumSize(320,440)
      for(const width of [360,390,768,1024,1280,1440,1920]){
        window.setContentSize(width,width<=390?844:width===1024?768:900)
        await delay(160)
        const dims=await js(`({width:innerWidth,body:document.body.scrollWidth,work:document.querySelector('main').scrollWidth,available:document.querySelector('main').clientWidth,content:document.querySelector('[data-scroll-region=screen]').scrollWidth,space:document.querySelector('[data-scroll-region=screen]').clientWidth})`)
        metrics.layouts.push(dims)
        fs.writeFileSync(path.join(root,'checkout-'+width+'.png'),(await window.webContents.capturePage()).toPNG())
      }
      window.setContentSize(1280,800)
      window.webContents.setZoomFactor(2)
      await delay(260)
      metrics.zoom=await js('({width:innerWidth,body:document.body.scrollWidth})')
      assert.ok(metrics.zoom.body<=metrics.zoom.width)
      fs.writeFileSync(path.join(root,'zoom.png'),(await window.webContents.capturePage()).toPNG())
      window.webContents.setZoomFactor(1)
      await delay(210)
      const proc=app.getAppMetrics().find(v=>v.pid===window.webContents.getOSProcessId())
      metrics.workingSetKB=proc.memory.workingSetSize
      metrics.cpu=proc.cpu.percentCPUUsage
      record()
    }
    await js("document.querySelector('.listings button:not(:disabled)').click()")
    await waitFor(`!!document.querySelector('[aria-label="Amount received"]')`)
    await js(`(()=>{const control=document.querySelector('select[aria-label="Business and branch"]');control.value='2';control.dispatchEvent(new Event('change',{bubbles:true}))})()`)
    await capture('discard')
    await click('Discard and continue')
    await waitFor(`document.querySelector('select[aria-label="Business and branch"]')?.value==='2' && !document.body.innerText.includes('UI Test Product')`)
    assert.equal((await js('window.api.getProducts()')).data.length,0)
    assert.equal((await js('window.api.getTodaySales()')).data.length,0)
    assert.equal(await js("!!document.querySelector('.print-receipt')"),false)
    await capture('branch-empty')
    console.log('PASS Electron branch switch removed prior products, sales and receipt')
  }
  await click('My Account')
  await fill(0, secret)
  await fill(1, replacement)
  await fill(2, replacement)
  await click('Change Password')
  await waitFor("document.body.innerText.includes('Password changed successfully')")
  await click('Sign out')
  await waitFor("document.body.innerText.includes('Sign in')")
  if(desktop){
    const service=process.env.POS_API_URL+'/v1/'
    const secondOwner={username:'secondowner',fullName:'Study Owner',plainPassword:require('node:crypto').randomUUID()}
    const register=await fetch(service+'tenants',{method:'POST',headers:{'Content-Type':'application/json','X-Provisioning':provisioning},
      body:JSON.stringify({owner:secondOwner,displayName:'Training cafe',legalName:'Fixture Cafe',code:'CAFE',profile:'cafe',locale:'en-PK',zone:'UTC',contact:'',config:{}})})
    assert.equal(register.status,201)
    const destination=(await register.json()).data
    const other=await fetch(service+'sessions',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({username:secondOwner.username,password:secondOwner.plainPassword})})
    assert.equal(other.status,201)
    const otherHeaders={'Content-Type':'application/json',Authorization:'Bearer '+other.headers.get('x-session-token')}
    const assigned=await fetch(service+'branches/local/memberships',{method:'PUT',headers:otherHeaders,
      body:JSON.stringify({username:'cashier',active:true,role:'Cashier',denied:[]})})
    assert.equal(assigned.status,200)
    await fetch(service+'sessions/current',{method:'DELETE',headers:otherHeaders})
    await fill(0,'cashier')
    await fill(1,secret)
    await click('Sign in')
    await waitFor("!!document.querySelector('nav [aria-current]')")
    assert.ok(!await js("document.querySelector('nav').innerText.includes('Users')"))
    assert.equal((await js("window.api.workspace('ACCESS_ROLES')")).success,false)
    const goTo=async id=>{
      assert.ok(Number.isSafeInteger(id))
      await js(`(()=>{const control=document.querySelector('[aria-label="Business and branch"]');control.value='`+id+`';control.dispatchEvent(new Event('change',{bubbles:true}))})()`)
      await waitFor(`document.querySelector('[aria-label="Business and branch"]')?.value==='`+id+`' && !document.body.innerText.includes('Opening branch')`)
    }
    const current=(await js("window.api.getSessionStatus()")).data.activeScope
    if(current.branchId!==1)await goTo(1)
    await waitFor("document.body.innerText.includes('House coffee')")
    await capture('cashier')
    await goTo(destination.branchId)
    await waitFor("document.body.innerText.includes('No products in this selection')")
    const switched=(await js("window.api.getSessionStatus()")).data.activeScope
    assert.equal(switched.tenantId,destination.tenantId)
    assert.equal(switched.branchId,destination.branchId)
    assert.ok(!await js("document.body.innerText.includes('House coffee')"))
    assert.equal((await js('window.api.getProducts()')).data.length,0)
    await capture('business-empty')
    await goTo(1)
    await waitFor("document.body.innerText.includes('House coffee')")
    console.log('PASS restricted cashier switches between two businesses and returns to original catalogue')
    const api=process.env.POS_API_URL+'/v1/'
    const auth=await fetch(api+'sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:replacement})})
    assert.equal(auth.status,201)
    const headers={'Content-Type':'application/json',Authorization:'Bearer '+auth.headers.get('x-session-token')}
    const revoke=await fetch(api+'branches/local/memberships',{method:'PUT',headers,body:JSON.stringify({username:'cashier',active:false,role:'Cashier',denied:[]})})
    assert.equal(revoke.status,200)
    await js("window.api.getSessionStatus()")
    await waitFor("document.body.innerText.includes('Your session ended')")
    assert.ok(!await js("document.body.innerText.includes('House coffee')"))
    await capture('expired')
    await fetch(api+'sessions/current',{method:'DELETE',headers})
    console.log('PASS logout, restricted cashier navigation, denied role read and revoked session reset')
  }
  console.log('PASS: Linux window, setup/login, all navigation screens, product selection, checkout, real IPC/PostgreSQL, password change, users, repayment, receipt/report PDF, workbook and backup.')
  for(const file of fs.readdirSync(path.join(temp,'Logs'))) {
    const log=fs.readFileSync(path.join(temp,'Logs',file),'utf8')
    for(const input of [secret,replacement,provisioning,process.env.POS_PG_PASSWORD,'UI Customer','03001234567'].filter(Boolean)) assert.ok(!log.includes(input),'Unexpected sensitive log field')
  }
  clearTimeout(deadline)
  app.quit()
}
app.on('will-quit', () => { clearTimeout(deadline); fs.rmSync(temp, {recursive:true,force:true}) })
require('../out/main/main.js')
