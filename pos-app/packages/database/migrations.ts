import {infrastructure,extraRelations} from './v3'
import { createHash } from 'node:crypto'
import { withTx, type Db } from './database'

// Immutable PostgreSQL baseline. Never run an old bootstrap over a partial schema.
const baseline = `
    -- Roles
    CREATE TABLE IF NOT EXISTS Roles (
      RoleID   INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      RoleName TEXT NOT NULL UNIQUE CHECK (RoleName IN ('Admin','Cashier'))
    );

    -- Users
    CREATE TABLE IF NOT EXISTS Users (
      UserID              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      Username            TEXT NOT NULL,
      PasswordHash        TEXT NOT NULL,
      FullName            TEXT NOT NULL,
      RoleID              INTEGER NOT NULL REFERENCES Roles(RoleID) ON DELETE RESTRICT,
      Status              TEXT NOT NULL DEFAULT 'Active' CHECK (Status IN ('Active','Inactive','Locked')),
      FailedLoginAttempts INTEGER NOT NULL DEFAULT 0 CHECK (FailedLoginAttempts >= 0),
      LastLoginAt         TIMESTAMPTZ,
      LockedUntil         TIMESTAMPTZ,
      CreatedAt           TIMESTAMPTZ NOT NULL DEFAULT now(),
      UpdatedAt           TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_nocase ON Users(lower(Username));
    CREATE INDEX IF NOT EXISTS idx_users_role ON Users(RoleID);

    -- Categories
    CREATE TABLE IF NOT EXISTS Categories (
      CategoryID   INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      CategoryName TEXT NOT NULL UNIQUE,
      Description  TEXT,
      IsActive     BOOLEAN NOT NULL DEFAULT true,
      CreatedAt    TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    -- Products
    CREATE TABLE IF NOT EXISTS Products (
      ProductID     INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      ProductName   TEXT NOT NULL,
      CategoryID    INTEGER NOT NULL REFERENCES Categories(CategoryID) ON DELETE RESTRICT,
      Brand         TEXT,
      Barcode       TEXT,
      PurchasePrice NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (PurchasePrice >= 0),
      SellingPrice  NUMERIC(12,2) NOT NULL CHECK (SellingPrice > 0),
      StockQuantity INTEGER NOT NULL DEFAULT 0 CHECK (StockQuantity >= 0),
      ReorderLevel  INTEGER NOT NULL DEFAULT 10 CHECK (ReorderLevel >= 0),
      IsActive      BOOLEAN NOT NULL DEFAULT true,
      CreatedAt     TIMESTAMPTZ NOT NULL DEFAULT now(),
      UpdatedAt     TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_products_name     ON Products(ProductName);
    CREATE INDEX IF NOT EXISTS idx_products_category ON Products(CategoryID);
    CREATE INDEX IF NOT EXISTS idx_products_active   ON Products(IsActive);
    CREATE INDEX IF NOT EXISTS idx_products_active_stock ON Products(IsActive, StockQuantity);
    CREATE INDEX IF NOT EXISTS idx_products_barcode  ON Products(Barcode);

    -- Customers
    CREATE TABLE IF NOT EXISTS Customers (
      CustomerID    INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      AccountNumber TEXT UNIQUE,
      FullName      TEXT NOT NULL,
      FatherName    TEXT,
      Phone         TEXT,
      Email         TEXT,
      Address       TEXT,
      LoyaltyPoints NUMERIC(12,2) NOT NULL DEFAULT 0,
      IsActive      BOOLEAN NOT NULL DEFAULT true,
      CreatedAt     TIMESTAMPTZ NOT NULL DEFAULT now(),
      UpdatedAt     TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_customers_name   ON Customers(FullName);
    CREATE INDEX IF NOT EXISTS idx_customers_phone  ON Customers(Phone);
    CREATE INDEX IF NOT EXISTS idx_customers_active ON Customers(IsActive);
    CREATE INDEX IF NOT EXISTS idx_customers_updated ON Customers(UpdatedAt);

    -- Sales
    CREATE TABLE IF NOT EXISTS Sales (
      SaleID          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      InvoiceNumber   TEXT NOT NULL UNIQUE,
      UserID          INTEGER NOT NULL REFERENCES Users(UserID) ON DELETE RESTRICT,
      CustomerID      INTEGER REFERENCES Customers(CustomerID) ON DELETE SET NULL,
      SaleDate        TIMESTAMPTZ NOT NULL DEFAULT now(),
      SubTotal        NUMERIC(12,2) NOT NULL DEFAULT 0,
      DiscountAmount  NUMERIC(12,2) NOT NULL DEFAULT 0,
      DiscountPercent NUMERIC(5,2)  NOT NULL DEFAULT 0,
      TaxAmount       NUMERIC(12,2) NOT NULL DEFAULT 0,
      NetTotal        NUMERIC(12,2) NOT NULL DEFAULT 0,
      PaidAmount      NUMERIC(12,2) NOT NULL DEFAULT 0,
      ChangeAmount    NUMERIC(12,2) NOT NULL DEFAULT 0,
      PaymentStatus   TEXT NOT NULL DEFAULT 'Completed' CHECK (PaymentStatus IN ('Pending','Completed','Refunded','Voided')),
      Notes           TEXT,
      IsVoided        BOOLEAN NOT NULL DEFAULT false,
      CreatedAt       TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_sales_date    ON Sales(SaleDate);
    CREATE INDEX IF NOT EXISTS idx_sales_invoice ON Sales(InvoiceNumber);
    CREATE INDEX IF NOT EXISTS idx_sales_user    ON Sales(UserID);
    CREATE INDEX IF NOT EXISTS idx_sales_customer ON Sales(CustomerID);
    CREATE INDEX IF NOT EXISTS idx_sales_customer_date ON Sales(CustomerID, SaleDate);
    CREATE INDEX IF NOT EXISTS idx_sales_payment_status ON Sales(PaymentStatus, IsVoided);
    CREATE INDEX IF NOT EXISTS idx_sales_customer_payment ON Sales(CustomerID, PaymentStatus, IsVoided);

    -- SaleItems
    CREATE TABLE IF NOT EXISTS SaleItems (
      SaleItemID   INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      SaleID       INTEGER NOT NULL REFERENCES Sales(SaleID) ON DELETE CASCADE,
      ProductID    INTEGER NOT NULL REFERENCES Products(ProductID) ON DELETE RESTRICT,
      ProductName  TEXT NOT NULL,
      Quantity     INTEGER NOT NULL CHECK (Quantity > 0),
      UnitPrice    NUMERIC(12,2) NOT NULL CHECK (UnitPrice >= 0),
      UnitCost     NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (UnitCost >= 0),
      LineDiscount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (LineDiscount >= 0),
      LineTotal    NUMERIC(12,2) NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_saleitems_sale    ON SaleItems(SaleID);
    CREATE INDEX IF NOT EXISTS idx_saleitems_product ON SaleItems(ProductID);
    CREATE INDEX IF NOT EXISTS idx_saleitems_product_sale ON SaleItems(ProductID, SaleID);

    -- ProductBackups
    CREATE TABLE IF NOT EXISTS ProductBackups (
      ProductBackupID INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      ProductID       INTEGER,
      Action          TEXT NOT NULL,
      DataPath        TEXT NOT NULL,
      ChecksumSha256  TEXT,
      CreatedByUserID INTEGER REFERENCES Users(UserID) ON DELETE SET NULL,
      CreatedAt       TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_productbackups_product ON ProductBackups(ProductID);

    -- Payments
    CREATE TABLE IF NOT EXISTS Payments (
      PaymentID     INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      SaleID        INTEGER NOT NULL REFERENCES Sales(SaleID) ON DELETE CASCADE,
      PaymentMethod TEXT NOT NULL DEFAULT 'Cash' CHECK (PaymentMethod IN ('Cash','Card','MobilePayment','Cheque','Other')),
      Amount        NUMERIC(12,2) NOT NULL CHECK (Amount > 0),
      PaymentDate   TIMESTAMPTZ NOT NULL DEFAULT now(),
      ReferenceNo   TEXT,
      Notes         TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_payments_sale ON Payments(SaleID);

    -- InventoryTransactions
    CREATE TABLE IF NOT EXISTS InventoryTransactions (
      InventoryTransactionID INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      ProductID              INTEGER NOT NULL REFERENCES Products(ProductID) ON DELETE RESTRICT,
      TransactionType        TEXT NOT NULL CHECK (TransactionType IN ('Sale','Purchase','Adjustment','Return','Void')),
      QuantityChange         INTEGER NOT NULL,
      OldStock               INTEGER NOT NULL,
      NewStock               INTEGER NOT NULL,
      UserID                 INTEGER NOT NULL REFERENCES Users(UserID) ON DELETE RESTRICT,
      Reason                 TEXT,
      SaleID                 INTEGER,
      CreatedAt              TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_inv_product   ON InventoryTransactions(ProductID);
    CREATE INDEX IF NOT EXISTS idx_inv_createdat ON InventoryTransactions(CreatedAt);

    -- AuditLogs
    CREATE TABLE IF NOT EXISTS AuditLogs (
      AuditLogID  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      UserID      INTEGER REFERENCES Users(UserID) ON DELETE SET NULL,
      Action      TEXT NOT NULL,
      EntityName  TEXT NOT NULL,
      EntityID    TEXT,
      Description TEXT NOT NULL,
      DeviceName  TEXT NOT NULL DEFAULT '',
      IPAddress   TEXT,
      CreatedAt   TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_audit_createdat ON AuditLogs(CreatedAt);
    CREATE INDEX IF NOT EXISTS idx_audit_user      ON AuditLogs(UserID);
    CREATE INDEX IF NOT EXISTS idx_audit_action    ON AuditLogs(Action);

    -- Settings
    CREATE TABLE IF NOT EXISTS Settings (
      SettingID    INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      SettingKey   TEXT NOT NULL UNIQUE,
      SettingValue TEXT NOT NULL,
      Description  TEXT,
      UpdatedAt    TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    -- BackupLogs
    CREATE TABLE IF NOT EXISTS BackupLogs (
      BackupID          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      BackupPath        TEXT NOT NULL,
      FileSizeBytes     INTEGER NOT NULL DEFAULT 0,
      BackupDate        TIMESTAMPTZ NOT NULL DEFAULT now(),
      CreatedByUserID   INTEGER REFERENCES Users(UserID) ON DELETE SET NULL,
      Status            TEXT NOT NULL DEFAULT 'Success' CHECK (Status IN ('Success','Failed')),
      ErrorMessage      TEXT,
      IsAutomatic       BOOLEAN NOT NULL DEFAULT false,
      ChecksumSha256    TEXT,
      MetadataPath      TEXT,
      VerifiedAt        TEXT,
      LastRestoredAt    TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_backup_date ON BackupLogs(BackupDate);
`
const defaults = `
    INSERT INTO Settings (SettingKey, SettingValue, Description) VALUES
      ('MinimumDataRetentionDays', '365', 'Minimum days to retain sales, customer, inventory, and audit data'),
      ('ReceiptHeaderMessage', 'Original sale receipt', 'Receipt header text'),
      ('ReceiptShowPhone', 'true', 'Show phone on receipts'),
      ('ReceiptShowAddress', 'true', 'Show address on receipts'),
      ('CurrencySymbol', 'Rs', 'Currency symbol'),
      ('BackupRetentionDays', '30', 'Days to keep automatic backup files')
    ON CONFLICT (SettingKey) DO NOTHING
`

const stabilization = `
  ALTER TABLE users ADD COLUMN auth_version integer NOT NULL DEFAULT 1;
  ALTER TABLE backuplogs ALTER COLUMN filesizebytes TYPE bigint;
  ALTER TABLE backuplogs ADD COLUMN manifest_sha256 text;
  ALTER TABLE productbackups ADD COLUMN snapshot_json text;
  CREATE TABLE invoice_counters (prefix text PRIMARY KEY, last_number bigint NOT NULL CHECK(last_number > 0));
  CREATE TABLE command_receipts (
    operation_id uuid PRIMARY KEY, actor integer NOT NULL REFERENCES users(userid),
    kind text NOT NULL, digest char(64) NOT NULL, outcome jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE UNIQUE INDEX pos_barcode ON products(barcode) WHERE barcode IS NOT NULL AND barcode <> '';
  CREATE UNIQUE INDEX pos_active_name ON products(lower(productname),coalesce(lower(brand),'')) WHERE isactive;
`
const steps = [baseline + defaults, stabilization, infrastructure]
const tables = [...baseline.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map(m => m[1].toLowerCase())

// Compare a pre-ledger installation with the actual expected PostgreSQL catalog,
// including keys and checks, before adopting it. Build the reference under a savepoint.
async function signature(tx: Pick<Db, "all">, schema: string, names = tables) {
  const columns = await tx.all(`
    SELECT c.relname, a.attname, format_type(a.atttypid,a.atttypmod) AS type,
           a.attnotnull, a.attidentity, pg_get_expr(d.adbin,d.adrelid) AS default_value
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
    WHERE n.nspname=$1 AND c.relname=ANY($2) AND a.attnum>0 AND NOT a.attisdropped
    ORDER BY c.relname,a.attname`,[schema,names])
  const constraints = await tx.all(`
    SELECT c.relname, pg_get_constraintdef(k.oid) AS def
    FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname=$1 AND c.relname=ANY($2) AND k.contype IN ('p','f','c','u')
    ORDER BY c.relname,def`,[schema,names])
  const unique = await tx.all(`
    SELECT c.relname, replace(pg_get_indexdef(i.indexrelid),quote_ident(n.nspname)||'.','') AS def
    FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname=$1 AND c.relname=ANY($2) AND i.indisunique AND i.indisvalid
    ORDER BY c.relname,def`,[schema,names])
  return JSON.stringify([columns,constraints,unique])
}

const digests = steps.map(sql => createHash('sha256').update(sql).digest('hex'))

async function schemaHash(tx: Pick<Db, 'all'>, version=3) {
  const catalog = await signature(tx,'public',[...tables,'command_receipts','invoice_counters',...(version===3?extraRelations:[])])
  const triggers = version===2 ? '' : JSON.stringify(await tx.all(`
    SELECT c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) AS definition, p.prosrc
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_proc p ON t.tgfoid=p.oid
    WHERE c.relnamespace='public'::regnamespace AND t.tgname IN ('capture_action','capture_stock','capture_payment')
    ORDER BY t.tgname`))
  return createHash('sha256').update(catalog+triggers).digest('hex')
}

// evolved: true means exactly v1–v4; a number N means exactly v1–vN. Evolutions verify their own checksums.
export async function verifyInstalledSchema(tx: Pick<Db,'all'>,evolved: boolean|number=false) {
  const history = await tx.all('SELECT version,checksum,schema_hash FROM schema_migrations ORDER BY version')
  if(evolved){
    const top=evolved===true?4:evolved
    if(top<4||history.length!==top||history.some((r,i)=>r.version!==i+1)||history.slice(0,3).some((r,i)=>r.checksum!==digests[i])) throw Error('Invalid migration history')
    return
  }
  if (history.length !== steps.length || history.some((row,index)=>row.version !== index+1 || row.checksum !== digests[index])
      || history[history.length-1].schema_hash !== await schemaHash(tx))
    throw new Error('Installed schema drift detected')
}

export async function runMigrations(target=3) {
  if (target!==3 && !(target===2 && process.env.POS_ENV==='test')) throw new Error('Unsupported migration target')
  await withTx(async tx => {
    await tx.get('SELECT pg_advisory_xact_lock(146008,1)')
    await tx.run('SET LOCAL search_path TO public')
    const exists = await tx.get("SELECT to_regclass('public.schema_migrations') AS ledger")
    if (!exists?.ledger) {
      await tx.run('CREATE TABLE schema_migrations(version integer PRIMARY KEY, checksum text NOT NULL, schema_hash text, applied_at timestamptz NOT NULL DEFAULT now())')
    }
    const history = await tx.all('SELECT version,checksum,schema_hash FROM schema_migrations ORDER BY version')
    if (history.some((row,index) => row.version !== index+1 || row.checksum !== digests[index]))
      throw new Error('Incompatible migration history or checksum')
    if (history.length < steps.length && process.env.POS_ENV === 'production' && process.env.POS_MIGRATE !== 'yes')
      throw new Error('Reviewed maintenance migration required before startup')
    if (!history.length) {
      const actual = await signature(tx,'public')
      if (actual === '[[],[],[]]') {
        await tx.run(baseline)
      } else {
        await tx.run('SAVEPOINT reference_schema')
        await tx.run('CREATE SCHEMA pos_reference')
        await tx.run('SET LOCAL search_path TO pos_reference')
        await tx.run(baseline)
        const expected = await signature(tx,'pos_reference')
        await tx.run('ROLLBACK TO SAVEPOINT reference_schema')
        if (actual !== expected) throw new Error('Incompatible legacy schema. Review the installation before migration.')
      }
      await tx.run(defaults)
      await tx.run('INSERT INTO schema_migrations(version,checksum) VALUES(1,$1)',[digests[0]])
    }
    if (history.length < 2) {
      await tx.run(stabilization)
      await tx.run('INSERT INTO schema_migrations(version,checksum) VALUES(2,$1)',[digests[1]])
    }
    if (history.length < 2)
      await tx.run('UPDATE schema_migrations SET schema_hash=$1 WHERE version=2',[await schemaHash(tx,2)])
    if (history.length===2 && history[1].schema_hash!==await schemaHash(tx,2)) throw new Error('Phase 1 schema drift')
    if (target===2 && history.length<=2) return
    if (history.length<3) {
      await tx.run(infrastructure)
      await tx.run('INSERT INTO schema_migrations(version,checksum,schema_hash) VALUES(3,$1,$2)',[digests[2],await schemaHash(tx)])
    }
    await verifyInstalledSchema(tx)
  })
}

// Persistent election. No automatic mode change on outage or restart.
export async function claimAuthority(mode:'legacy'|'api') {
  await withTx(async tx=>{
    const row=await tx.get("SELECT writer FROM pos_authority WHERE scope='local'")
    if (!row) throw new Error('Missing authority')
    if (!row.writer) {
      await tx.run("UPDATE pos_authority SET writer=$1 WHERE scope='local' AND writer IS NULL",[mode])
    }
    if ((await tx.get("SELECT writer FROM pos_authority WHERE scope='local'"))?.writer!==mode)
      throw new Error('This installation belongs to another writer mode')
  })
}
