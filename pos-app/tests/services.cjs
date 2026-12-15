const {db,assert,id,migrate,seed,session,invoke,ok,fail,run,routes,IPC,window,load,
  sale,auth,user,product,stock,settings,debt,report,audit,backup}=require('./fixture.cjs')
const fs=require('node:fs')
const path=require('node:path')
const {get,all,withTx}=db
const secret=id()
const creds={username:'operator',password:secret}
const item={productName:'Cotton',categoryId:1,purchasePrice:1.25,sellingPrice:2.55,stockQuantity:100,reorderLevel:3,barcode:'001'}
const request=(userId,productId,paidAmount=2.55)=>({userId,operationId:id(),cartItems:[{productId,quantity:1,lineDiscount:0}],paymentMethod:'Cash',paidAmount})
const count=async table=>(await get('SELECT count(*) AS n FROM '+table)).n
async function invariants() {
  const checks=[
    'SELECT FROM products WHERE stockquantity<0',
    'SELECT FROM sales GROUP BY invoicenumber HAVING count(*)>1',
    `SELECT FROM (SELECT *, lag(newstock) OVER(PARTITION BY productid ORDER BY inventorytransactionid) AS prior
      FROM inventorytransactions) t WHERE oldstock+quantitychange<>newstock OR prior<>oldstock`,
    `SELECT FROM products p WHERE stockquantity<>(SELECT sum(quantitychange) FROM inventorytransactions WHERE productid=p.productid)`,
    `SELECT FROM sales s WHERE paidamount-changeamount<>coalesce((SELECT sum(amount) FROM payments WHERE saleid=s.saleid),0)
       OR paidamount-changeamount>nettotal OR (paymentstatus='Completed' AND paidamount-changeamount<>nettotal)
       OR (paymentstatus='Pending' AND paidamount-changeamount>=nettotal)`,
    `SELECT FROM sales s WHERE NOT EXISTS(SELECT FROM saleitems i WHERE i.saleid=s.saleid)
      OR NOT EXISTS(SELECT FROM auditlogs a WHERE a.entityid=s.saleid::text AND action='SALE_COMPLETED')`
  ]
  for (const sql of checks) assert.equal((await all(sql)).length,0,sql)
}
// Hold a real conflicting lock until independent backends have arrived at the barrier.
async function race(lock, calls) {
  const gate=await db.getDb().connect()
  let results
  try {
    await gate.query('BEGIN')
    await gate.query(lock)
    results=Promise.all(calls.map(call=>call()))
    let blocked=0
    for(let n=0;n<100 && blocked<2;n++) {
      await new Promise(r=>setTimeout(r,25))
      await gate.query('SELECT pg_stat_clear_snapshot()')
      blocked=Number((await gate.query("SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND pid<>pg_backend_pid()")).rows[0].count)
    }
    assert.ok(blocked>=2,'Expected overlapping PostgreSQL transactions: '+lock)
  } finally {
    await gate.query('ROLLBACK')
    gate.release()
  }
  const values=await results
  await invariants()
  return values
}
run(async()=>{
  assert.throws(()=>db.configuration({POS_ENV:'production'}))
  assert.throws(()=>db.configuration({...process.env,POS_PG_DB:'postgres'}))
  await Promise.all([migrate(),migrate()])
  await Promise.all([seed(),seed()])
  assert.equal(await count('schema_migrations'),2)
  assert.deepEqual((await all('SELECT rolename FROM roles ORDER BY rolename')).map(r=>r.rolename),['Admin','Cashier'])
  assert.equal((await auth.getSetupStatus()).data.setupRequired,true)
  assert.deepEqual(await get("SELECT $1::int AS id,'?' AS literal, NULL AS absent, true AS active, 42::bigint AS amount,1.23::numeric AS money", [12]),
    {id:12,literal:'?',absent:null,active:true,amount:42,money:1.23})
  await withTx(async tx=>{
    await tx.run("SET LOCAL TIME ZONE 'America/New_York'")
    assert.deepEqual(await tx.get("SELECT '2026-03-08 04:59Z'::timestamptz::date AS prior, '2026-03-08 05:00Z'::timestamptz::date AS next, '2026-03-08 07:00Z'::timestamptz AS time"),
      {prior:'2026-03-07',next:'2026-03-08',time:'2026-03-08T07:00:00.000Z'})
  })
  const setup=await race("SELECT pg_advisory_xact_lock(146008,2)",['operator','alternate'].map(username=>()=>auth.createInitialAdmin({username,fullName:'Test Operator',plainPassword:secret})))
  assert.equal(setup.filter(x=>x.success).length,1)
  creds.username=(await get('SELECT username FROM users')).username
  const login=await auth.login(creds)
  ok(login)
  const actor=login.user.userId
  const roles=ok(await user.getAllRoles())
  const cashierRole=roles.find(r=>r.roleName==='Cashier').roleId
  const cashier={username:'cashier1',fullName:'Second Operator',roleId:cashierRole,plainPassword:id()}
  ok(await user.create(cashier,actor))
  fail(await user.create(cashier,actor))
  const users=ok(await user.getAllUsers())
  assert.ok(users.every(r=>!Object.keys(r).some(k=>/password|hash/i.test(k))))
  const cid=users.find(u=>u.username===cashier.username).userId
  fail(await user.update({userId:actor,fullName:'Test Operator',status:'Inactive',roleId:cashierRole},actor))
  const categories=ok(await product.getAllCategories())
  assert.ok(categories.length>=10 && categories.every(r=>r.categoryId && r.categoryName))
  const config={...ok(await settings.getAll()),ShopPhone:'0000000',ShopAddress:'Synthetic',TaxPercent:'10',InvoicePrefix:'SS'}
  ok(await settings.updateAll(config,actor))
  assert.equal(ok(await settings.getAll()).TaxPercent,'10')
  fail(await settings.updateAll({...config,TaxPercent:'101'},actor))
  fail(await settings.updateAll({...config,BackupFolderPath:'../'},actor))
  ok(await product.create(item,actor))
  fail(await product.create(item,actor))
  fail(await product.create({...item,productName:'Another'},actor))
  fail(await product.create({...item,categoryId:9999},actor))
  fail(await product.create({...item,purchasePrice:1.001},actor))
  const p=ok(await product.search('001'))[0]
  const pid=p.productId
  assert.equal(ok(await product.getById(pid)).purchasePrice,1.25)
  assert.equal(ok(await product.getById(9999)),undefined)
  assert.equal(ok(await product.getAllForStock())[0].stockQuantity,100)
  ok(await product.deactivate(pid,actor))
  fail(await sale.completeSale(request(actor,pid)))
  ok(await product.activate(pid,actor))
  assert.equal(ok(await product.getAll()).length,1)
  const snapshots=ok(await backup.getProductBackups(pid))
  assert.equal(snapshots.length,3)
  assert.equal(ok(await backup.readProductBackupFile(snapshots[0].dataPath)).product.productId,pid)
  const originalFile=path.join(process.env.POS_DATA_DIR,'Backups','product-backups',snapshots[0].dataPath)
  fs.renameSync(originalFile,originalFile+'.missing')
  assert.equal(ok(await backup.readProductBackupFile(snapshots[0].dataPath)).product.productId,pid)
  fail(await backup.readProductBackupFile('../'+snapshots[0].dataPath))
  console.log('PASS fresh migration, bootstrap, settings, users, product CRUD and snapshots')

  const money=load('../shared/money')
  assert.equal(money.cents(9999999999.99),999999999999)
  for(const bad of [null,'1',NaN,Infinity,-1,1.001,1e10]) assert.throws(()=>money.cents(bad))
  assert.deepEqual(money.totals(5,0,1000),{discount:0,tax:1,net:6})
  assert.deepEqual(money.totals(1000,1000,1000),{discount:100,tax:90,net:990})
  for(const invalid of [{paidAmount:-1},{paidAmount:1.001},{paymentMethod:'Card'},{discountPercent:101},
    {taxPercent:0},{paidAmount:0},{cartItems:[]},{cartItems:[{productId:pid,unitPrice:1,quantity:1,lineDiscount:0}]},
    {cartItems:[{productId:pid,quantity:-1,lineDiscount:0}]}])
    fail(await sale.completeSale({...request(actor,pid),...invalid}))
  fail(await sale.completeSale({...request(cid,pid,5),discountPercent:6}))
  assert.equal(await count('sales'),0)
  const first=request(actor,pid,3)
  const posted=await sale.completeSale(first)
  ok(posted)
  assert.deepEqual([posted.subTotal,posted.taxAmount,posted.netTotal,posted.changeAmount],[2.55,.26,2.81,.19])
  assert.match(posted.invoiceNumber,/^SS-\d{8}-000001$/)
  assert.deepEqual(await sale.completeSale(first),posted)
  fail(await sale.completeSale({...first,paidAmount:4}))
  const detail=ok(await sale.getByInvoice(posted.invoiceNumber))
  assert.equal(detail.items[0].productName,'Cotton')
  assert.equal(detail.payments[0].amount,2.81)
  assert.equal(detail.items[0].unitCost,undefined)
  fail(await sale.getByInvoice(posted.invoiceNumber,cid))
  const day=load('../shared/dates').localDate()
  assert.equal(ok(await sale.getTodaySales())[0].saleId,posted.saleId)
  assert.equal(ok(await sale.getRange(day,day))[0].grossProfit,1.30)
  const daily=ok(await report.getDailyReport(day,day))[0]
  assert.deepEqual([daily.date,daily.netRevenue,daily.totalCost,daily.itemsSold,daily.grossProfit],[day,2.81,1.25,1,1.30])
  assert.equal(ok(await report.getProductReport(day,day))[0].totalRevenue,2.55)
  assert.equal(ok(await report.getCashierReport(day,day))[0].collectedAmount,2.81)
  assert.equal(ok(await report.getDashboard()).todayNetSales,2.81)
  assert.equal(ok(await report.getDailyReport('2000-01-01','2000-01-02')).length,0)
  fail(await report.getDailyReport('2025-02-29',day))
  await invariants()
  console.log('PASS exact money, stored tax, invoice detail, replay and independent report totals')

  const adjust=(delta)=>({operationId:id(),productId:pid,quantityChange:delta,userId:actor,reason:'Count correction'})
  const lock='SELECT FROM products WHERE productid='+pid+' FOR UPDATE'
  const cashierSale=()=>sale.completeSale(request(cid,pid,2.81))
  const many=await race(lock,Array(20).fill(cashierSale))
  many.forEach(ok)
  assert.equal(new Set(many.map(r=>r.invoiceNumber)).size,20)
  const repeated=request(actor,pid,3)
  const copies=await race(lock,Array(20).fill(()=>sale.completeSale(repeated)))
  assert.equal(new Set(copies.map(r=>r.saleId)).size,1)
  copies.forEach(ok)
  const delta=adjust(2)
  const mixed=await race(lock,[()=>stock.adjustStock(delta),()=>stock.adjustStock(adjust(1)),cashierSale])
  mixed.forEach(ok)
  ok(await stock.adjustStock(delta))
  fail(await stock.adjustStock({...delta,quantityChange:3}))
  assert.equal(ok(await product.getById(pid)).stockQuantity,80)
  assert.ok(ok(await stock.getHistory(pid)).some(r=>r.quantityChange===2 && r.newStock===r.oldStock+2))
  const edit=ok(await product.getAllForStock())[0]
  const updated=await race(lock,[3,4].map(sellingPrice=>()=>product.update({...edit,expectedVersion:edit.version,sellingPrice},actor)))
  assert.equal(updated.filter(r=>r.success).length,1)
  assert.equal(ok(await sale.getByInvoice(posted.invoiceNumber)).items[0].unitPrice,2.55)
  const current=ok(await product.getById(pid))
  ok(await product.update({...current,expectedVersion:current.version,sellingPrice:2.55},actor))
  ok(await stock.adjustStock(adjust(-79)))
  assert.equal(ok(await product.getLowStock())[0].stockQuantity,1)
  const last=await race(lock,[cashierSale,()=>sale.completeSale(request(actor,pid,3))])
  assert.equal(last.filter(r=>r.success).length,1)
  fail(await stock.adjustStock(adjust(-1)))
  const voidId=last.find(r=>r.success).saleId
  const voids=await race('SELECT FROM sales WHERE saleid='+voidId+' FOR UPDATE',[id(),id()].map(key=>()=>sale.voidSale(voidId,actor,'Return item',key)))
  assert.equal(voids.filter(r=>r.success).length,1)
  assert.equal(ok(await product.getById(pid)).stockQuantity,1)
  ok(await stock.adjustStock(adjust(10)))
  console.log('PASS independent-connection barriers: 20 checkouts, 20 replays, edits, stock, last item and void')

  ok(await settings.updateAll({...config,TaxPercent:'0'},actor))
  const credit=()=>sale.completeSale({...request(actor,pid,0),customerName:'Fixture',customerFatherName:'Example',customerPhone:'0000000000'})
  const bill=await credit()
  ok(bill)
  const next=await credit()
  ok(next)
  assert.equal(next.customerId,bill.customerId)
  const account=bill.customerId
  const pay=(amount,key=id())=>debt.recordPayment(account,amount,actor,key)
  assert.equal(ok(await debt.getOutstanding())[0].amountToBePaid,5.10)
  const key=id()
  assert.equal(ok(await pay(3,key)).amountToBePaid,2.10)
  ok(await pay(3,key))
  assert.equal(ok(await sale.getByInvoice(bill.invoiceNumber)).paymentStatus,'Completed')
  assert.equal(ok(await sale.getByInvoice(next.invoiceNumber)).paidAmount,.45)
  fail(await pay(2.11))
  const dueLock='SELECT FROM sales WHERE saleid='+next.saleId+' FOR UPDATE'
  const racing=await race(dueLock,[()=>pay(2.10),()=>pay(2.10)])
  assert.equal(racing.filter(r=>r.success).length,1)
  const third=await credit()
  ok(third)
  const cross=await race('SELECT FROM sales WHERE saleid='+third.saleId+' FOR UPDATE',[()=>pay(1),()=>sale.voidSale(third.saleId,actor,'Correction',id())])
  ok(cross[1])
  assert.equal(ok(await debt.getOutstanding()).length,0)
  fail(await pay(1))
  assert.ok(ok(await audit.getLogs()).some(e=>e.action==='SALE_VOIDED' && e.entityId===String(third.saleId)))
  console.log('PASS FIFO, duplicate, excess, concurrent repayment, void versus repayment')

  const make=async (name,price,cost)=>{
    ok(await product.create({...item,productName:name,barcode:name,purchasePrice:cost,sellingPrice:price},actor))
    return ok(await product.search(name))[0].productId
  }
  const a=await make('Three',3,1)
  const b=await make('Five',5,2)
  const combined={...request(actor,a,10),cartItems:[
    {productId:a,quantity:2,lineDiscount:1},{productId:b,quantity:1,lineDiscount:0}],discountAmount:1}
  ok(await settings.updateAll(config,actor))
  const multi=await sale.completeSale(combined)
  ok(multi)
  assert.deepEqual([multi.subTotal,multi.discountAmount,multi.taxAmount,multi.netTotal,multi.changeAmount],[11,2,.90,9.90,.10])
  const split=ok(await report.getProductReport(day,day))
  for(const [productId,discount] of [[a,1.50],[b,.50]]) {
    const row=split.find(p=>p.productId===productId)
    assert.deepEqual([row.totalRevenue,row.totalDiscount,row.grossProfit],[4.50,discount,2.50])
  }
  const reversed=await race('SELECT FROM products WHERE productid='+a+' FOR UPDATE',
    [combined.cartItems,[...combined.cartItems].reverse()].map(cartItems=>()=>sale.completeSale({...combined,operationId:id(),cartItems})))
  reversed.forEach(ok)
  const voidKey=id()
  ok(await sale.voidSale(multi.saleId,actor,'Duplicate',voidKey))
  ok(await sale.voidSale(multi.saleId,actor,'Duplicate',voidKey))
  assert.equal(ok(await product.getById(a)).stockQuantity,96)
  ok(await settings.updateAll({...config,TaxPercent:'0'},actor))
  const zero=await sale.completeSale({...request(actor,a,0),discountPercent:100})
  ok(zero)
  assert.equal(zero.netTotal,0)
  const penny=await make('Minimum',.01,0)
  const minimum=await sale.completeSale(request(actor,penny,.01))
  ok(minimum)
  assert.equal(minimum.netTotal,.01)
  const charge=productId=>sale.completeSale({...request(actor,productId,0),customerId:account,customerName:'Fixture',customerFatherName:'Example',customerPhone:'0000000000'})
  const dueA=await charge(a),dueB=await charge(b)
  ok(dueA);ok(dueB)
  const amountKey=id()
  assert.equal(ok(await pay(4.50,amountKey)).amountToBePaid,3.50)
  assert.equal(ok(await pay(4.50,amountKey)).amountToBePaid,3.50)
  assert.equal(ok(await sale.getByInvoice(dueB.invoiceNumber)).paidAmount,1.50)
  const aggregate=await get('SELECT sum(nettotal) AS net,sum(paidamount-changeamount) AS paid FROM sales WHERE NOT isvoided')
  const summary=ok(await report.getDailyReport(day,day))[0]
  assert.equal(summary.netRevenue,aggregate.net)
  assert.equal(ok(await report.getDashboard()).todayOutstanding,3.50)
  assert.equal(ok(await report.getCashierReport(day,day)).reduce((n,r)=>n+Math.round(r.collectedAmount*100),0),Math.round(aggregate.paid*100))
  await invariants()
  console.log('PASS line and invoice allocations, reversed carts, void replay, zero, penny, 3+5 due less 4.50, ledger totals')
  const state=()=>get(`SELECT (SELECT count(*) FROM command_receipts) receipts,(SELECT count(*) FROM sales) sales,
    (SELECT sum(amount) FROM payments) paid,(SELECT sum(stockquantity) FROM products) stock,
    (SELECT count(*) FROM inventorytransactions) movements,(SELECT count(*) FROM saleitems) items,
    (SELECT count(*) FROM auditlogs) logs,(SELECT json_agg(t) FROM invoice_counters t) counter`)
  const before=await state()
  const retry=request(actor,pid)
  await db.run("CREATE FUNCTION test_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test'; END $$; CREATE TRIGGER simulate_failure BEFORE INSERT ON auditlogs FOR EACH ROW EXECUTE FUNCTION test_failure()")
  fail(await sale.completeSale(retry))
  assert.deepEqual(await state(),before)
  await db.run('ALTER TABLE auditlogs DISABLE TRIGGER simulate_failure')
  ok(await sale.completeSale(retry))
  const committed=await state()
  await assert.rejects(withTx(async tx=>{
    await tx.run('UPDATE products SET stockquantity=0')
    await tx.get('SELECT pg_terminate_backend(pg_backend_pid())')
  }),e=>e.code==='57P01'||/terminated/.test(e.message))
  assert.deepEqual(await state(),committed)
  await invariants()
  console.log('PASS transaction rollback on audit failure and disconnected backend, retry')
  assert.equal(routes.size,Object.keys(IPC).length)
  for(const handler of routes.values()){
    fail(await handler({sender:{}}))
    fail(await handler({sender:window.webContents,senderFrame:{url:window.webContents.mainFrame.url}}))
  }
  fail(await invoke('USERS_GET_ALL'))
  fail(await invoke('AUTH_LOGIN',{username:['bad'],password:id()}))
  fail(await invoke('AUTH_LOGIN',{username:'x'.repeat(1001),password:id()}))
  const cashLogin={username:cashier.username,password:cashier.plainPassword}
  ok(await invoke('AUTH_LOGIN',cashLogin))
  for (const method of ['USERS_GET_ALL','BACKUP_CREATE','BACKUP_HISTORY','AUDIT_GET_LOGS','REPORTS_DASHBOARD',
    'DEBTS_GET_ALL','ROLES_GET_ALL','STOCK_GET_PRODUCTS','PRODUCTS_LOW_STOCK','REPORTS_EXPORT_EXCEL']) fail(await invoke(method))
  fail(await invoke('PRODUCTS_GET_BY_ID',true))
  fail(await invoke('PRODUCTS_SEARCH','x'.repeat(101)))
  fail(await invoke('SALES_GET_BY_INVOICE',posted.invoiceNumber))
  fail(await invoke('SALES_VOID',posted.saleId,actor,'Invalid',id()))
  fail(await invoke('STOCK_ADJUST',adjust(1)))
  fail(await invoke('DEBTS_RECORD_PAYMENT',account,1,id()))
  fail(await invoke('SETTINGS_SET',config))
  fail(await invoke('PRODUCTS_CREATE',item))
  fail(await invoke('USERS_CREATE',cashier))
  for (const [method,arg] of [['PRODUCTS_SEARCH','001'],['PRODUCTS_GET_ALL'],['PRODUCTS_GET_BY_ID',pid]]) {
    const result=ok(await invoke(method,arg))
    const row=Array.isArray(result)?result[0]:result
    assert.equal(row.productId,pid)
    assert.ok(!/purchase|cost|supplier|profit/i.test(JSON.stringify(row)))
  }
  assert.equal(ok(await invoke('SETTINGS_GET_ALL')).BackupFolderPath,undefined)
  const forged=await invoke('SALES_COMPLETE',request(actor,pid))
  ok(forged)
  assert.equal(ok(await sale.getByInvoice(forged.invoiceNumber)).userId,cid)
  const entry=users.find(u=>u.userId===cid)
  ok(await user.update({...entry,status:'Inactive'},actor))
  fail(await invoke('AUTH_SESSION_STATUS'))
  fail(await invoke('AUTH_LOGIN',cashLogin))
  ok(await user.update({...entry,status:'Active'},actor))
  for(let n=0;n<5;n++) fail(await auth.login({...cashLogin,password:id()}))
  fail(await auth.login(cashLogin))
  ok(await invoke('AUTH_LOGIN',creds))
  ok(await invoke('USERS_UNLOCK',cid))
  ok(await invoke('AUTH_LOGIN',cashLogin))
  ok(await invoke('AUTH_CHANGE_PASSWORD',actor,cashLogin.password,id()))
  fail(await invoke('AUTH_SESSION_STATUS'))
  const signed=await invoke('AUTH_LOGIN',creds)
  ok(signed)
  assert.ok(!/hash|password|authversion/i.test(JSON.stringify(signed)))
  const clock=Date.now
  try { Date.now=()=>clock()+86400000;fail(await invoke('PRODUCTS_GET_ALL')) } finally {Date.now=clock}
  ok(await invoke('AUTH_LOGIN',creds))
  ok(await invoke('AUTH_LOGOUT'))
  fail(await invoke('PRODUCTS_GET_ALL'))
  console.log('PASS sender and frame on '+routes.size+' channels, cashier filters, attribution, lock/unlock, session revocation')
  await backup.checkAutomaticBackup()
  await backup.checkAutomaticBackup()
  assert.equal(ok(await backup.getHistory()).filter(b=>b.isAutomatic).length,1)
  const {backupPath:name}=ok(await backup.createBackup(actor))
  const file=path.join(process.env.POS_DATA_DIR,'Backups',name)
  const manifestBytes=fs.readFileSync(file+'.json')
  const manifest=JSON.parse(manifestBytes)
  assert.equal(Object.keys(manifest.tables).length,16)
  assert.equal(fs.statSync(file).mode&0o777,0o600)
  ok(await backup.verifyBackup(name))
  fail(await backup.verifyBackup('../'+name))
  fs.renameSync(file+'.json',file+'.saved')
  fail(await backup.verifyBackup(name))
  fs.renameSync(file+'.saved',file+'.json')
  const bytes=fs.readFileSync(file)
  fs.writeFileSync(file,bytes.subarray(0,40))
  fail(await backup.restoreBackup(name,actor))
  fs.writeFileSync(file,Buffer.alloc(bytes.length))
  fail(await backup.verifyBackup(name))
  fs.writeFileSync(file,bytes)
  fs.writeFileSync(file+'.json',JSON.stringify({...manifest,version:0}))
  fail(await backup.restoreBackup(name,actor))
  fs.writeFileSync(file+'.json',manifestBytes)
  const target=process.env.POS_RECOVERY_DB
  process.env.POS_RECOVERY_DB=process.env.POS_PG_DB
  fail(await backup.restoreBackup(name,actor))
  process.env.POS_RECOVERY_DB=target
  const business='SELECT count(*) AS bills,sum(nettotal)::text AS net,sum(paidamount-changeamount)::text AS paid FROM sales'
  const original=(await get(business))
  const adminRole=roles.find(r=>r.roleName==='Admin').roleId
  ok(await user.create({username:'otheradmin',fullName:'Other Operator',roleId:adminRole,plainPassword:id()},actor))
  const admins=ok(await user.getAllUsers()).filter(row=>row.roleId===adminRole)
  const demoted=await race('SELECT pg_advisory_xact_lock(146008,2)',admins.map(row=>()=>user.update({...row,roleId:cashierRole},actor)))
  assert.equal(demoted.filter(r=>r.success).length,1)
  const surviving=ok(await user.getAllUsers()).filter(row=>row.roleId===adminRole)
  assert.equal(surviving.length,1)
  for (const row of admins) ok(await user.update(row,surviving[0].userId))
  const originalPath=process.env.PATH
  const tools=path.join(process.env.POS_DATA_DIR,'only-list')
  fs.mkdirSync(tools)
  fs.symlinkSync(path.join(originalPath.split(':')[0],'pg_restore'),path.join(tools,'pg_restore'))
  try {
    process.env.PATH=tools
    fail(await backup.restoreBackup(name,actor))
    assert.equal(backup.isBusy(),false)
    assert.ok(ok(await backup.getHistory()).some(b=>b.status==='Failed'))
  } finally {process.env.PATH=originalPath}
  const started=Date.now()
  const staging=backup.restoreBackup(name,actor)
  fail(await backup.createBackup(actor))
  assert.equal(backup.isRestoring(),true)
  ok(await staging)
  console.log('Safety copy + cross-cluster restore and reconciliation ms',Date.now()-started)
  assert.ok(!backup.isBusy())
  fail(await backup.restoreBackup(name,actor))
  assert.ok(ok(await backup.getHistory()).some(b=>b.backupPath.includes('BeforeRestore')))
  const recovered=new (require('pg').Client)({...db.configuration(),host:process.env.POS_PG_HOST+'/recovery',database:target})
  await recovered.connect()
  try {
    const row=(await recovered.query(business)).rows[0]
    const due=await recovered.query("SELECT sum(nettotal-paidamount+changeamount) AS due FROM sales WHERE paymentstatus='Pending' AND NOT isvoided")
    assert.equal(due.rows[0].due,'3.50')
    assert.equal((await recovered.query("SELECT count(*) AS n FROM schema_migrations")).rows[0].n,'2')
    assert.equal((await recovered.query("SELECT count(*) AS n FROM pg_tables WHERE schemaname='public'")).rows[0].n,'16')
    assert.equal((await recovered.query("SELECT stockquantity FROM products WHERE productid=$1",[pid])).rows[0].stockquantity,ok(await product.getById(pid)).stockQuantity)
    await assert.rejects(recovered.query("INSERT INTO payments(saleid,amount) VALUES(9999,1)"),e=>e.code==='23503')
    assert.deepEqual({...row,bills:Number(row.bills)},original)
  } finally {await recovered.end()}
  assert.deepEqual(await get(business),original)
  await invariants()
  console.log('PASS dump, invalid files, contention, safety copy, actual isolated restore and 16 table fingerprints')
})
