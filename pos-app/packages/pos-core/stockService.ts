import { command } from '../database/commands'
import { all, type Db } from '../database/database'
import { auditService } from './auditService'
import { backupService } from './backupService'
import { logger } from '../utils/logger'
import { PublicError, publicErrorMessage } from '../utils/safeErrors'
import type { StockAdjustmentRequest, ServiceResult } from '../../shared/types'

export const stockService = {
  adjustStock: async (req: StockAdjustmentRequest): Promise<ServiceResult> => {
    try {
      await command('stock', req.userId, req.operationId, req,async (tx: Db) => {
        if (!Number.isInteger(req.productId) || req.productId <= 0) throw new PublicError('Choose a valid product.')
        if (!Number.isInteger(req.quantityChange) || req.quantityChange === 0 || Math.abs(req.quantityChange) > 100000) {
          throw new PublicError('Enter a valid non-zero stock adjustment.')
        }
        const reason = String(req.reason ?? '').trim()
        if (reason.length < 3 || reason.length > 500) throw new PublicError('Reason must be between 3 and 500 characters.')

        const prod = await tx.get('SELECT StockQuantity, ProductName, SellingPrice FROM Products WHERE ProductID = $1 AND IsActive = true FOR UPDATE', [req.productId]) as any
        if (!prod) throw new PublicError('Choose an active product.')

        const newStock = prod.stockquantity + req.quantityChange
        if (newStock > 100000000 || newStock * prod.sellingprice > 35000000000000) throw new PublicError('Unsupported stock level.')
        if (newStock < 0) {
          throw new PublicError(`Adjustment would result in negative stock. Current: ${prod.stockquantity}`)
        }

        await tx.run('UPDATE Products SET StockQuantity = $1, UpdatedAt = now() WHERE ProductID = $2', [newStock, req.productId])

        await tx.run(
          `INSERT INTO InventoryTransactions (ProductID, TransactionType, QuantityChange, OldStock, NewStock, UserID, Reason)
           VALUES ($1, 'Adjustment', $2, $3, $4, $5, $6)`,
          [req.productId, req.quantityChange, prod.stockquantity, newStock, req.userId, reason]
        )

        const updatedProduct = await tx.get(
          'SELECT productid AS "productId", productname AS "productName", barcode, categoryid AS "categoryId", brand, purchaseprice AS "purchasePrice", sellingprice AS "sellingPrice", stockquantity AS "stockQuantity", reorderlevel AS "reorderLevel", isactive AS "isActive", createdat AS "createdAt", updatedat AS "updatedAt" FROM products WHERE ProductID = $1',
          [req.productId]
        )
        const backupResult = await backupService.insertProductBackup(updatedProduct as any, 'ADJUSTMENT', req.userId, { before: prod, after: updatedProduct }, tx)
        if (!backupResult.success) throw new PublicError(backupResult.message || 'Product backup failed.')

        await auditService.log('STOCK_ADJUSTED', 'Product', `Stock adjusted for ${prod.productname} by ${req.quantityChange}. Reason: ${reason}`, req.userId, req.productId.toString(), tx)
      })
      return { success: true, message: 'Stock adjusted successfully' }
    } catch (error: any) {
      logger.error('Stock adjustment failed')
      return { success: false, message: publicErrorMessage(error) }
    }
  },

  getHistory: async (productId: number) => {
    try {
      const data = await all(`
        SELECT t.inventorytransactionid AS "inventoryTransactionId", t.productid AS "productId", t.transactiontype AS "transactionType", t.quantitychange AS "quantityChange", t.oldstock AS "oldStock", t.newstock AS "newStock", t.userid AS "userId", t.reason, t.saleid AS "saleId", t.createdat AS "createdAt", u.Username AS "userName", p.ProductName AS "productName"
        FROM InventoryTransactions t
        JOIN Users u ON t.UserID = u.UserID
        JOIN Products p ON t.ProductID = p.ProductID
        WHERE t.ProductID = $1
        ORDER BY t.CreatedAt DESC
        LIMIT 100
      `, [productId])
      return { success: true, data, message: '' }
    } catch (error: any) {
      return { success: false, message: publicErrorMessage(error), data: [] }
    }
  }
}
