// Linux ImageMagick. Low-frequency PNG comparison tolerates glyph rasterization.
const fs=require('node:fs')
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const base='../../evidence/phase4/after/'
const samples=['setup','login','checkout','cart','overview','settings']
const signatures={}
for(const theme of ['dark','light'])for(const name of samples){
  const key=theme+'/'+name
  signatures[key]=execFileSync('convert',[base+key+'.png','-resize','24x15!','-colorspace','Gray','-depth','8','gray:-']).toString('base64')
}
if(process.argv[2]==='--accept-reviewed'){
  fs.writeFileSync('tests/visual-baseline.json',JSON.stringify(signatures,null,2)+'\n')
  process.exit(0)
}
const baseline=require('./visual-baseline.json')
for(const [key,data] of Object.entries(signatures)){
  const pixels=Buffer.from(data,'base64')
  const gold=Buffer.from(baseline[key],'base64')
  assert.equal(pixels.length,360)
  const delta=Array.from(pixels,(v,i)=>Math.abs(v-gold[i]))
  assert.ok(delta.reduce((sum,x)=>sum+x,0)/pixels.length<=3 && Math.max(...delta)<=55,'Inspect '+key)
}
const results=JSON.parse(fs.readFileSync(base+'observations.json'))
const views='setup login login-error products stock backups debts reports users settings my-account checkout payment-error partial cart review receipt change-access repayment overview business-active properties branches devices-active access-active roles audit-active reports-active sales-chart payments stock-history catalogue search discard branch-empty cashier business-empty expired'.split(' ')
for(const theme of ['dark','light'])for(const name of views){
  assert.ok(results.views.includes(theme+'/'+name),name)
  assert.deepEqual(results.accessibility.find(x=>x.name===name&&x.theme===theme)?.issues,[],theme+'/'+name)
  assert.equal(execFileSync('identify',['-format','%wx%h',base+theme+'/'+name+'.png'],{encoding:'utf8'}),'1280x800')
}
assert.deepEqual(results.layouts.map(v=>v.width),[360,390,768,1024,1280,1440,1920])
for(const v of results.layouts)assert.ok(v.body<=v.width&&v.work<=v.available&&v.content<=v.space,String(v.width))
assert.ok(results.zoom.width<=640&&results.zoom.body<=results.zoom.width)
console.log('PASS 12 image comparisons, 76 accessibility and dimension checks, 7 checkout widths and 200% zoom')
