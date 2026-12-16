const {run,db,assert,id,migrate,seed,ok,sale,debt,report,load}=require('./fixture.cjs')
const ddl=require('node:fs').readFileSync(__dirname+'/legacy.sql','utf8')
const tables=Array.from(ddl.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g),m=>m[1].toLowerCase())
const snapshot=async()=>{
  const result={}
  for(const table of tables){
    result[table]=(await db.get(`SELECT count(*) AS records,md5(string_agg((to_jsonb(t)-'tenant_id'-'branch_id'-'catalogue_id'-'branch_export'-'auth_version'-'manifest_sha256'-'snapshot_json')::text,'' ORDER BY  (to_jsonb(t)-'tenant_id'-'branch_id'-'catalogue_id'-'branch_export'-'auth_version'-'manifest_sha256'-'snapshot_json')::text)) AS digest FROM ${table} t`))
    assert.ok(result[table].records>0)
  }
  return result
}
const noLedger=async()=>assert.equal((await db.get("SELECT to_regclass('schema_migrations') AS ledger")).ledger,null)
run(async()=>{
  assert.equal(tables.length,13)
  await db.run("CREATE TABLE roles(bad integer)")
  await assert.rejects(migrate(),/Incompatible legacy schema/)
  await noLedger()
  await db.run('ALTER TABLE roles RENAME TO incompatible_fixture')
  await db.run(ddl)
  await db.run(`INSERT INTO roles(rolename) VALUES('Admin');
    INSERT INTO categories(categoryname) VALUES('Legacy');
    INSERT INTO products(productname,barcode,categoryid,sellingprice,purchaseprice,stockquantity)
      VALUES ('Cotton','012',1,7.25,3,9),('COTTON','014',1,1,0,1);
    INSERT INTO customers(accountnumber,fullname) VALUES('LEGACY','Synthetic');
    INSERT INTO settings(settingkey,settingvalue) VALUES('InvoicePrefix','OLD');`)
  await db.run("INSERT INTO users(username,passwordhash,fullname,roleid) VALUES('operator',$1,'Legacy Operator',1)",[await require('bcryptjs').hash(id(),12)])
  await db.run(`INSERT INTO sales(invoicenumber,userid,customerid,subtotal,nettotal,paidamount,paymentstatus)
      VALUES('OLD-'||to_char(current_date,'YYYYMMDD')||'-000098',1,1,7.25,7.25,2,'Pending');
    INSERT INTO saleitems(saleid,productid,productname,quantity,unitprice,unitcost,linetotal) VALUES(1,1,'Cotton',1,7.25,3,7.25);
    INSERT INTO inventorytransactions(productid,transactiontype,quantitychange,oldstock,newstock,userid,saleid) VALUES(1,'Sale',-1,10,9,1,1);
    INSERT INTO payments(saleid,amount) VALUES(1,2);
    INSERT INTO auditlogs(userid,action,entityname,description) VALUES(1,'LEGACY','Sale','Synthetic');
    INSERT INTO backuplogs(backuppath) VALUES('historical.db');
    INSERT INTO productbackups(productid,action,datapath) VALUES(1,'CREATE','historical.json');`)
  const duplicate=await snapshot()
  await assert.rejects(migrate(),e=>e.code==='23505')
  await noLedger()
  assert.deepEqual(await snapshot(),duplicate)
  await db.run("UPDATE products SET productname='Second product' WHERE productid=2")
  const before=await snapshot()
  await migrate(2)
  assert.deepEqual(await snapshot(),before)
  assert.equal((await db.get('SELECT count(*) n FROM schema_migrations')).n,2)
  await migrate()
  await migrate()
  assert.deepEqual(await snapshot(),before)
  await seed()
  const seeded=await snapshot()
  await seed()
  assert.deepEqual(await snapshot(),seeded)
  assert.equal(ok(await debt.getOutstanding())[0].amountToBePaid,5.25)
  const day=load('../shared/dates').localDate()
  assert.equal(ok(await report.getDailyReport(day,day))[0].grossProfit,4.25)
  const posted=await sale.completeSale({operationId:id(),userId:1,cartItems:[{productId:1,quantity:1,lineDiscount:0}],paymentMethod:'Cash',paidAmount:7.25})
  ok(posted)
  assert.match(posted.invoiceNumber,/^OLD-\d{8}-000099$/)
  assert.equal(posted.saleId,2)
  assert.equal((await db.get('SELECT nettotal FROM sales WHERE saleid=1')).nettotal,7.25)
  await assert.rejects(db.run("INSERT INTO payments(saleid,amount) VALUES(999,1)"),e=>e.code==='23503')
  await db.run('ALTER TABLE sales RENAME COLUMN notes TO unexpected')
  await assert.rejects(migrate(),/drift/)
  await db.run('ALTER TABLE sales RENAME COLUMN unexpected TO notes')
  await migrate()
  const ledger=await db.get('SELECT checksum FROM schema_migrations WHERE version=1')
  await db.run("UPDATE schema_migrations SET checksum='changed' WHERE version=1")
  await assert.rejects(migrate(),/checksum/)
  // Undo only the deliberate checksum fault in this disposable fixture.
  await db.run('UPDATE schema_migrations SET checksum=$1 WHERE version=1',[ledger.checksum])
  const legacy=await snapshot()
  const {migrateOwnership,verifyV4}=load('../packages/database/v4')
  await migrateOwnership({code:'FIXTURE',name:'Synthetic upgrade',branch:'MAIN',zone:'UTC',owner:1})
  await db.withTx(verifyV4)
  assert.deepEqual(await snapshot(),legacy)
  console.log('PASS populated 13-table installation through migrations 1–4')
  console.log('PASS partial schema, duplicate rollback, 13-table preservation, repeat migration and seeding, historical debt, invoice gap, FK and checksum')
})
