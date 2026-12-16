import { command } from '../database/commands'
import { cents, rate, totals, percent } from '../../shared/money'
import {execution} from '../database/context'
import { validDate, localDate } from '../../shared/dates'
import { all, get, type Db } from '../database/database'
import { auditService } from './auditService'
import { logger } from '../utils/logger'
import { PublicError, publicErrorMessage } from '../utils/safeErrors'
import type { CompleteSaleRequest, PaymentStatus, SaleResult, ServiceResult } from '../../shared/types'

function normalizeMobile(value?: string) {
  const trimmed = String(value ?? '').trim()
  if (!trimmed) return ''
  const cleaned = trimmed.replace(/[^\d+]/g, '')
  if (cleaned.startsWith('+')) return `+${cleaned.slice(1).replace(/\+/g, '')}`
  return cleaned.replace(/\+/g, '')
}

function isValidMobile(value: string) {
  const digits = value.replace(/\D/g, '')
  return digits.length >= 7 && digits.length <= 15
}

function normalizeAccountNumber(value?: string) {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 30)
}

function accountNumberForCustomer(customerId: number) {
  return `CUS-${customerId.toString().padStart(6, '0')}`
}

export const saleService = {
  completeSale: async (req: CompleteSaleRequest): Promise<SaleResult> => {
    try {
      const result = await command('sale',req.userId,req.operationId,req,async (tx: Db) => {
        if (!Number.isInteger(req.userId) || req.userId <= 0) {
          throw new PublicError('A valid cashier is required.')
        }

        const cashier = await tx.get(`
          SELECT u.UserID, r.RoleName AS "roleName"
          FROM Users u
          JOIN Roles r ON u.RoleID = r.RoleID
          WHERE u.UserID = $1 AND u.Status = 'Active' AND r.RoleName IN ('Admin', 'Cashier')
        `, [req.userId]) as any
        if (!cashier) throw new PublicError('Cashier account is not active or is not allowed to make sales.')

        if (!Array.isArray(req.cartItems) || req.cartItems.length === 0) {
          throw new PublicError('Add at least one product before completing a sale.')
        }

        if ((req.notes?.length ?? 0) > 500 || (req.paymentReference?.length ?? 0) > 100)
          throw new PublicError('Payment details too long.')
        const settings = await tx.all('SELECT settingkey,settingvalue FROM settings ORDER BY settingkey FOR SHARE')
        const policy = Object.fromEntries(settings.map(row => [row.settingkey,row.settingvalue]))
        const taxBp = rate(Number(policy.TaxPercent))
        if (req.taxPercent !== undefined && rate(req.taxPercent) !== taxBp)
          throw new PublicError('Tax changed. Refresh the bill.')
        const limit = rate(Number(policy[(execution.getStore()?.branchId?execution.getStore()?.grants.includes('discount.override'):cashier.roleName === 'Admin') ? 'AdminMaxDiscountPercent' : 'CashierMaxDiscountPercent']))
        if (req.cartItems.length > 1000) throw new PublicError('Too many items.')
        const ids = req.cartItems.map(item => item.productId)
        if (new Set(ids).size !== ids.length || ids.some(id => !Number.isSafeInteger(id) || id <= 0))
          throw new PublicError('Invalid or repeated product.')
        const products = await tx.all(`SELECT productid, productname, sellingprice, purchaseprice, stockquantity
          FROM products WHERE productid=ANY($1::int[]) AND isactive ORDER BY productid FOR UPDATE`,[ids])
        const locked = new Map(products.map(row => [row.productid,row]))
        let gross = 0
        let discounts = 0
        const cartRows = req.cartItems.map(item => {
          const prod = locked.get(item.productId)
          if (!prod || !Number.isSafeInteger(item.quantity) || item.quantity <= 0 || item.quantity > 100000 || item.quantity > prod.stockquantity)
            throw new PublicError('Product unavailable or invalid quantity.')
          if ((item.unitPrice !== undefined && item.unitPrice !== prod.sellingprice) ||
              (item.productName !== undefined && item.productName !== prod.productname))
            throw new PublicError('Product changed. Review the bill.')
          const line = cents(prod.sellingprice) * item.quantity
          const reduction = cents(item.lineDiscount)
          if (!Number.isSafeInteger(line) || reduction > line) throw new PublicError('Invalid line amount.')
          gross += line
          discounts += reduction
          return {item, prod, unitPrice:prod.sellingprice, unitCost:prod.purchaseprice, lineTotal:(line-reduction)/100}
        })
        const amounts = totals(gross, rate(req.discountPercent ?? 0), taxBp, cents(req.discountAmount ?? 0), discounts)
        if (amounts.discount > percent(gross,limit)) throw new PublicError('Discount exceeds permitted limit.')
        const subTotal = gross/100
        const calculatedDiscount = amounts.discount/100
        const effectiveDiscountPercent = Number((BigInt(amounts.discount)*10000n + BigInt(Math.floor(gross/2))) / BigInt(gross))/100
        const calculatedTax = amounts.tax/100
        const netTotal = amounts.net/100
        const tender = cents(req.paidAmount)
        const paidAmount = tender/100
        const amountDue = Math.max(0,amounts.net-tender)/100
        const changeAmount = Math.max(0,tender-amounts.net)/100
        const collectedAmount = Math.min(tender,amounts.net)/100
        const paymentStatus: PaymentStatus = amountDue > 0 ? 'Pending' : 'Completed'

        const day = await tx.get("SELECT to_char(current_date,'YYYYMMDD') AS stamp")
        const prefix = policy.InvoicePrefix + '-' + day!.stamp + '-'
        if (!/^[A-Za-z0-9-]{1,12}$/.test(policy.InvoicePrefix)) throw new PublicError('Invalid invoice series.')
        const counter = await tx.get('UPDATE invoice_counters SET last_number=last_number+1 WHERE prefix=$1 RETURNING last_number',[prefix]) ?? await tx.get(`
          INSERT INTO invoice_counters(prefix,last_number)
          SELECT $1, COALESCE(MAX(substring(invoicenumber FROM length($1)+1)::bigint),0)+1
          FROM sales WHERE starts_with(invoicenumber,$1) AND substring(invoicenumber FROM length($1)+1) ~ '^[0-9]+$'
          ON CONFLICT(${execution.getStore()?.branchId?'tenant_id,branch_id,':''}prefix) DO UPDATE SET last_number=invoice_counters.last_number+1
          RETURNING last_number`,[prefix])
        const invoiceNumber = prefix + String(counter!.last_number).padStart(6,'0')
        if (req.customerId !== undefined && (!Number.isSafeInteger(req.customerId) || req.customerId <= 0))
          throw new PublicError('Invalid customer.')
        if ((req.customerPhone && !/^\+?[\d ()-]{7,30}$/.test(req.customerPhone)) ||
            (req.customerAccountNumber && !/^[a-zA-Z0-9-]{1,30}$/.test(req.customerAccountNumber)))
          throw new PublicError('Invalid account or mobile number.')
        const customerName = req.customerName?.trim()
        const customerFatherName = req.customerFatherName?.trim()
        const customerPhone = normalizeMobile(req.customerPhone)
        const customerEmail = req.customerEmail?.trim()
        const requestedAccountNumber = amountDue > 0 ? normalizeAccountNumber(req.customerAccountNumber) : ''
        let customerId: number | null = amountDue > 0 ? req.customerId || null : null
        let customerAccountNumber: string | undefined

        if (customerName && customerName.length > 100) throw new PublicError('Customer name must be 100 characters or fewer.')
        if (customerFatherName && customerFatherName.length > 100) throw new PublicError('Father name must be 100 characters or fewer.')
        if (customerPhone && customerPhone.length > 30) throw new PublicError('Customer phone must be 30 characters or fewer.')
        if (customerEmail && (customerEmail.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail))) {
          throw new PublicError('Customer email is not valid.')
        }
        if (amountDue > 0) {
          if (!customerName) throw new PublicError('Customer name is required to open or use an account.')
          if (!customerFatherName) throw new PublicError('Father name is required to open or use an account.')
          if (!customerPhone || !isValidMobile(customerPhone)) throw new PublicError('A valid mobile number is required to open or use an account.')
        }
        if (req.paymentMethod !== 'Cash') {
          throw new PublicError('Only cash payments are accepted at checkout.')
        }

        if (amountDue > 0)
          await tx.get('SELECT pg_advisory_xact_lock(hashtextextended($1,2))',[customerPhone])
        if (amountDue > 0 && customerId) {
          const customer = await tx.get('SELECT customerid, accountnumber, phone FROM Customers WHERE CustomerID = $1 AND IsActive = true FOR UPDATE', [customerId]) as any
          if (!customer) throw new PublicError('Selected customer is inactive or does not exist.')
          if (normalizeMobile(customer.phone) !== customerPhone || (requestedAccountNumber && customer.accountnumber !== requestedAccountNumber)) throw new PublicError('Account ID and mobile number do not match the same customer.')
          customerAccountNumber = customer.accountnumber || accountNumberForCustomer(customerId)
          if (!customer.accountnumber) {
            await tx.run('UPDATE Customers SET AccountNumber = $1, UpdatedAt = now() WHERE CustomerID = $2', [customerAccountNumber, customerId])
          }
        }

        if (amountDue > 0 && !customerId && (requestedAccountNumber || customerPhone)) {
          let existing: any = null
          if (requestedAccountNumber) {
            existing = await tx.get(
              `SELECT customerid, accountnumber, phone FROM Customers WHERE AccountNumber = $1 AND IsActive = true LIMIT 1 FOR UPDATE`,
              [requestedAccountNumber]
            )
            if (!existing) throw new PublicError('Account ID was not found. Leave it blank to open a new account.')
            if (existing?.phone && customerPhone && normalizeMobile(existing.phone) !== customerPhone) {
              throw new PublicError('Account ID and mobile number do not match the same customer.')
            }
          }

          if (!existing && customerPhone) {
            existing = await tx.get(`
              SELECT customerid, accountnumber, phone FROM Customers
              WHERE Phone = $1 AND IsActive = true
              ORDER BY CustomerID DESC
              LIMIT 1 FOR UPDATE
            `, [customerPhone])
          }

          if (existing) {
            customerId = Number(existing.customerid)
            customerAccountNumber = existing.accountnumber || accountNumberForCustomer(customerId)
            await tx.run(
              `UPDATE Customers
               SET FullName = COALESCE($1, FullName),
                   FatherName = COALESCE($2, FatherName),
                   Phone = COALESCE($3, Phone),
                   Email = COALESCE($4, Email),
                   AccountNumber = CASE
                     WHEN AccountNumber IS NULL OR trim(AccountNumber) = '' THEN $5
                     ELSE AccountNumber
                   END,
                   UpdatedAt = now()
               WHERE CustomerID = $6`,
              [customerName || null, customerFatherName || null, customerPhone || null, customerEmail || null, customerAccountNumber, customerId]
            )
          }
        }

        if (!customerId && amountDue > 0) {
          const customerInfo = await tx.run(
            `INSERT INTO Customers (FullName, FatherName, Phone, Email, UpdatedAt)
             VALUES ($1, $2, $3, $4, now()) RETURNING customerid`,
            [customerName, customerFatherName, customerPhone, customerEmail || null]
          )
          customerId = Number(customerInfo.rows[0].customerid)
          customerAccountNumber = accountNumberForCustomer(customerId)
          await tx.run('UPDATE Customers SET AccountNumber = $1 WHERE CustomerID = $2', [customerAccountNumber, customerId])
        }

        const saleInfo = await tx.run(
          `INSERT INTO Sales (InvoiceNumber, UserID, CustomerID, SubTotal, DiscountAmount, DiscountPercent, TaxAmount, NetTotal, PaidAmount, ChangeAmount, PaymentStatus, Notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING saleid, saledate`,
          [invoiceNumber, req.userId, customerId, subTotal, calculatedDiscount, effectiveDiscountPercent, calculatedTax, netTotal, paidAmount, changeAmount, paymentStatus, req.notes || null]
        )
        const saleId = Number(saleInfo.rows[0].saleid)

        for (const { item, prod, unitPrice, unitCost, lineTotal } of cartRows) {
          const itemName = prod.productname
          await tx.run(
            `INSERT INTO SaleItems (SaleID, ProductID, ProductName, Quantity, UnitPrice, UnitCost, LineDiscount, LineTotal)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [saleId, item.productId, itemName, item.quantity, unitPrice, unitCost, item.lineDiscount, lineTotal]
          )
          const stockUpdate = await tx.run(
            `UPDATE Products SET StockQuantity = StockQuantity - $1, UpdatedAt = now()
             WHERE ProductID = $2 AND IsActive = true AND StockQuantity >= $1`,
            [item.quantity, item.productId]
          )
          if (stockUpdate.rowCount !== 1) throw new PublicError(`${itemName} is no longer active or does not have enough stock.`)

          await tx.run(
            `INSERT INTO InventoryTransactions (ProductID, TransactionType, QuantityChange, OldStock, NewStock, UserID, Reason, SaleID)
             VALUES ($1, 'Sale', $2, $3, $4, $5, $6, $7)`,
            [item.productId, -item.quantity, prod.stockquantity, prod.stockquantity - item.quantity, req.userId, `Sale ${invoiceNumber}`, saleId]
          )
        }

        if (collectedAmount > 0) {
          await tx.run(
            'INSERT INTO Payments (SaleID, PaymentMethod, Amount, ReferenceNo) VALUES ($1, $2, $3, $4)',
            [saleId, 'Cash', collectedAmount, req.paymentReference || null]
          )
        }

        await tx.run(
          `INSERT INTO AuditLogs (UserID, Action, EntityName, EntityID, Description) VALUES ($1, 'SALE_COMPLETED', 'Sale', $2, $3)`,
          [
            req.userId,
            saleId,
            `Sale ${invoiceNumber} ${paymentStatus === 'Pending' ? 'saved with unpaid balance' : 'completed'} for ${netTotal.toFixed(2)}${customerId ? ` for customer ${customerId}` : ''}${amountDue > 0 ? `, due ${amountDue.toFixed(2)}` : ''}.`
          ]
        )

        const items = cartRows.map(({item,prod,unitPrice,lineTotal}) => ({
          productId:prod.productid, productName:prod.productname, unitPrice, quantity:item.quantity, lineTotal
        }))
        return { saleId, items, paidAmount, createdAt: saleInfo.rows[0].saledate, subTotal, taxAmount: calculatedTax, discountAmount: calculatedDiscount, invoiceNumber, netTotal, changeAmount, amountDue, paymentStatus, customerId: customerId || undefined, customerAccountNumber }
      })

      logger.info('Sale confirmed.')
      return {
        success: true,
        message: result.paymentStatus === 'Pending' ? 'Sale saved with unpaid customer balance.' : 'Sale completed successfully.',
        ...result
      }
    } catch (error: any) {
      logger.error('Sale request failed')
      return { success: false, message: publicErrorMessage(error, 'Check the sale status before starting a new bill.') }
    }
  },

  getTodaySales: async (userId?: number) => {
    try {
      const today = execution.getStore()?.branchId?(await get('SELECT current_date AS day'))!.day:localDate()
      const data = await all(
        `SELECT s.saleid AS "saleId", s.invoicenumber AS "invoiceNumber", s.saledate AS "saleDate",
                s.userid AS "userId", s.subtotal AS "subTotal", s.discountamount AS "discountAmount",
                s.discountpercent AS "discountPercent", s.taxamount AS "taxAmount", s.nettotal AS "netTotal",
                s.paidamount AS "paidAmount", s.changeamount AS "changeAmount", s.isvoided AS "isVoided",
                s.paymentstatus AS "paymentStatus", u.fullname AS "cashierName"
         FROM Sales s
         JOIN Users u ON s.UserID = u.UserID
         WHERE (s.SaleDate)::date = $1::date AND ($2::int IS NULL OR s.UserID = $2::int)
         ORDER BY s.SaleDate DESC`,
        [today, userId ?? null]
      )
      return { success: true, data, message: '' }
    } catch (error: any) {
      return { success: false, message: publicErrorMessage(error), data: [] }
    }
  },

  getByInvoice: async (invoiceNumber: string, userId?: number) => {
    try {
      const sale = await get(
        `SELECT s.saleid AS "saleId", s.invoicenumber AS "invoiceNumber", s.saledate AS "saleDate",
                s.userid AS "userId", s.subtotal AS "subTotal", s.discountamount AS "discountAmount",
                s.discountpercent AS "discountPercent", s.taxamount AS "taxAmount", s.nettotal AS "netTotal",
                s.paidamount AS "paidAmount", s.changeamount AS "changeAmount", s.isvoided AS "isVoided",
                s.paymentstatus AS "paymentStatus", u.fullname AS "cashierName"
         FROM Sales s
         JOIN Users u ON s.UserID = u.UserID
         WHERE s.InvoiceNumber = $1 AND ($2::int IS NULL OR s.UserID = $2::int)`,
        [invoiceNumber, userId ?? null]
      ) as any

      if (!sale) return { success: false, message: 'Invoice not found', data: null }

      sale.items = await all('SELECT productid AS "productId", productname AS "productName", quantity, unitprice AS "unitPrice", linediscount AS "lineDiscount", linetotal AS "lineTotal" FROM SaleItems WHERE SaleID = $1 ORDER BY saleitemid', [sale.saleId])
      sale.payments = await all('SELECT paymentmethod AS "paymentMethod", amount, paymentdate AS "paymentDate" FROM Payments WHERE SaleID = $1', [sale.saleId])

      return { success: true, data: sale, message: '' }
    } catch (error: any) {
      return { success: false, message: publicErrorMessage(error), data: null }
    }
  },

  getRange: async (startDate: string, endDate: string) => {
    try {
      if (!validDate(startDate) || !validDate(endDate)) {
        return { success: false, message: 'Choose a valid start and end date.', data: [] }
      }
      if (startDate > endDate) return { success: false, message: 'Start date cannot be after end date.', data: [] }
      const data = await all(
        `WITH item_totals AS (
          SELECT si.SaleID,
                 COUNT(si.SaleItemID) as itemCount,
                 COALESCE(SUM(si.Quantity), 0) as itemsSold,
                 round(COALESCE(SUM(si.Quantity * COALESCE(si.UnitCost, 0)), 0), 2) as totalCost,
                 string_agg(si.ProductName || ' x' || si.Quantity, ', ' ORDER BY si.SaleItemID) as itemSummary
          FROM SaleItems si
          LEFT JOIN Products p ON si.ProductID = p.ProductID
          GROUP BY si.SaleID
        ),
        payment_totals AS (
          SELECT SaleID,
                 string_agg(PaymentMethod, ', ') as paymentMethods,
                 COALESCE(SUM(Amount), 0) as collectedAmount
          FROM Payments
          GROUP BY SaleID
        )
        SELECT s.SaleID AS "saleId",
               s.InvoiceNumber AS "invoiceNumber",
               s.UserID AS "userId",
               s.CustomerID AS "customerId",
               c.FullName AS "customerName",
               c.Phone AS "customerPhone",
               u.FullName AS "cashierName",
               s.SaleDate AS "saleDate",
               COALESCE(it.itemCount, 0) AS "itemCount",
               COALESCE(it.itemsSold, 0) AS "itemsSold",
               it.itemSummary AS "itemSummary",
               s.SubTotal AS "subTotal",
               s.DiscountAmount AS "discountAmount",
               s.DiscountPercent AS "discountPercent",
               s.TaxAmount AS "taxAmount",
               s.NetTotal AS "netTotal",
               s.PaidAmount AS "paidAmount",
               s.ChangeAmount AS "changeAmount",
               round(CASE
                 WHEN s.NetTotal > (s.PaidAmount - s.ChangeAmount) THEN s.NetTotal - (s.PaidAmount - s.ChangeAmount)
                 ELSE 0
               END, 2) AS "amountDue",
               s.PaymentStatus AS "paymentStatus",
               COALESCE(pt.paymentMethods, 'Unpaid') AS "paymentMethods",
               round(s.PaidAmount, 2) AS "tenderedAmount",
               round(COALESCE(pt.collectedAmount, s.PaidAmount - s.ChangeAmount), 2) AS "collectedAmount",
               round(COALESCE(it.totalCost, 0), 2) AS "totalCost",
               round(COALESCE((s.SubTotal - s.DiscountAmount) - COALESCE(it.totalCost, 0), 0), 2) AS "grossProfit",
               s.IsVoided AS "isVoided"
        FROM Sales s
        JOIN Users u ON s.UserID = u.UserID
        LEFT JOIN Customers c ON s.CustomerID = c.CustomerID
        LEFT JOIN item_totals it ON s.SaleID = it.SaleID
        LEFT JOIN payment_totals pt ON s.SaleID = pt.SaleID
        WHERE (s.SaleDate)::date >= $1::date AND (s.SaleDate)::date <= $2::date AND s.IsVoided = false
        ORDER BY s.SaleDate DESC`,
        [startDate, endDate]
      )
      return { success: true, data, message: '' }
    } catch (error: any) {
      return { success: false, message: publicErrorMessage(error), data: [] }
    }
  },

  voidSale: async (saleId: number, userId: number, reason: string, operationId: string): Promise<ServiceResult> => {
    try {
      await command('void',userId,operationId,{saleId,reason},async tx => {
        if (!Number.isSafeInteger(saleId) || saleId<1 || reason.trim().length<3 || reason.length>500)
          throw new PublicError('Invalid sale or reason.')
        const sale = await tx.get(`UPDATE sales SET isvoided=true,paymentstatus='Voided'
          WHERE saleid=$1 AND NOT isvoided AND paymentstatus IN ('Completed','Pending')
          RETURNING invoicenumber`,[saleId])
        if (!sale) throw new PublicError('Sale not eligible for void.')
        const items = await tx.all('SELECT productid, quantity FROM saleitems WHERE saleid=$1 ORDER BY productid',[saleId])
        for (const item of items) {
          const product = await tx.get('UPDATE products SET stockquantity=stockquantity+$1,updatedat=now() WHERE productid=$2 RETURNING stockquantity',[item.quantity,item.productid])
          if (!product) throw new Error('Missing product')
          await tx.run(`INSERT INTO inventorytransactions(productid,transactiontype,quantitychange,oldstock,newstock,userid,reason,saleid)
            VALUES($1,'Void',$2,$3,$4,$5,$6,$7)`,[item.productid,item.quantity,product.stockquantity-item.quantity,product.stockquantity,userId,reason,saleId])
        }
        await auditService.log('SALE_VOIDED','Sale','Void only, no cash refund. '+reason,userId,String(saleId),tx)
      })
      return {success:true,message:'Sale voided and inventory restored. No money refunded.'}
    } catch (error) {
      return {success:false,message:publicErrorMessage(error)}
    }
  }
}
