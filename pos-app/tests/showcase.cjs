// File-only synthetic component gallery. No preload, credentials or database.
const {app,BrowserWindow}=require('electron')
const path=require('node:path')
const fs=require('node:fs')
const assert=require('node:assert/strict')
app.setPath('userData',fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ss-studio-')))
app.commandLine.appendSwitch('force-device-scale-factor','1')
setTimeout(()=>{console.error('Studio deadline');app.exit(1)},24000)
const out=path.resolve('../../evidence/phase4/previews')
const delay=ms=>new Promise(r=>setTimeout(r,ms))
app.whenReady().then(async()=>{
  const win=new BrowserWindow({useContentSize:true,width:1280,height:850,autoHideMenuBar:true,webPreferences:{backgroundThrottling:false,sandbox:true,contextIsolation:true,nodeIntegration:false}})
  const js=code=>win.webContents.executeJavaScript(code,true)
  win.webContents.on('render-process-gone',(_,d)=>console.log(d))
  await win.loadFile(path.resolve('../../evidence/phase4/studio/index.html'))
  await delay(250)
  assert.equal(await js('typeof window.api'),'undefined')
  fs.mkdirSync(out,{recursive:true})
  const metrics={}
  async function capture(name){
    await delay(190)
    assert.ok(await js("document.body.scrollWidth<=innerWidth"),name)
    fs.writeFileSync(path.join(out,name+'.png'),(await win.webContents.capturePage()).toPNG())
  }
  for(const [id,name] of ['floor','kitchen','waiter','reservations','components'].entries()){
    if(id===2||id===3)win.setContentSize(id===2?390:1280,id===2?844:850)
    await delay(140)
    const t=performance.now()
    await js(`document.querySelectorAll('nav button')[${id}].click();true`)
    if(id===4){
      await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')
      metrics.gridMs=Math.round(performance.now()-t)
    }
    await capture(name)
    if(id===0){
      await js("document.querySelector('.seat').click()")
      await delay(120)
      assert.equal(await js("document.querySelector('h1').textContent"),'Table 01')
    }
  }
  assert.equal(await js("document.querySelectorAll('tbody tr').length"),12)
  await js("document.querySelector('th button').click()")
  await js("document.querySelector('th button').click()")
  await delay(120)
  assert.equal(await js("document.querySelector('td').textContent"),'1000')
  for(const [i,state] of ['loading','empty','error','denied','offline'].entries()){
    await js(`document.querySelectorAll('input[type=radio]')[${i+1}].click()`)
    await capture(state)
  }
  await js("document.querySelector('.study button').click()")
  await capture('drawer')
  assert.ok(await js("!!document.activeElement.closest('dialog')"))
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'})
  await delay(200)
  assert.ok(!await js("!!document.querySelector('dialog')"))
  fs.writeFileSync(path.join(out,'metrics.json'),JSON.stringify(metrics))
  console.log('PASS isolated previews, 1k grid sort, state variants, dialog focus and Escape',metrics)
  app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
