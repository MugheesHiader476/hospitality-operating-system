import { auditService } from './auditService'
import { cents } from '../../shared/money'
import { command } from '../database/commands'
import { all, type Db } from '../database/database'
import { logger } from '../utils/logger'
import { PublicError, publicErrorMessage } from '../utils/safeErrors'

export const debtService = {
  recordPayment: async (customerId: number, amount: number, userId: number, operationId: string) => {
    try {
      if (!Number.isSafeInteger(customerId) || customerId <= 0) throw new PublicError('Choose a valid customer account.')
      if (cents(amount) <= 0) throw new PublicError('Enter a positive payment with at most two decimal places.')
      const amountToBePaid = await command('repay',userId,operationId,{customerId,amount},async (tx: Db) => {
        const sales = await tx.all(
          `SELECT s.SaleID AS "saleId", round((s.NetTotal - s.PaidAmount + s.ChangeAmount) * 100) as due
           FROM Sales s JOIN Customers c ON c.CustomerID = s.CustomerID
           WHERE s.CustomerID = $1 AND c.IsActive = true AND s.IsVoided = false AND s.PaymentStatus = 'Pending'
           ORDER BY s.SaleDate, s.SaleID FOR UPDATE OF s`,
          [customerId]
        ) as Array<{ saleId: number; due: number }>
        const totalDue = sales.reduce((sum, sale) => sum + Number(sale.due), 0)
        if (!Number.isSafeInteger(totalDue) || sales.some(row => row.due <= 0)) throw new PublicError('Review account balance.')
        let remaining = cents(amount)
        if (!totalDue || remaining > totalDue) throw new PublicError('Payment exceeds the current outstanding balance.')
        for (const sale of sales) {
          if (remaining <= 0) break
          const applied = Math.min(remaining, Number(sale.due))
          await tx.run(
            "INSERT INTO Payments (SaleID, PaymentMethod, Amount, Notes) VALUES ($1, 'Cash', $2, 'Account repayment')",
            [sale.saleId, applied / 100]
          )
          const update = await tx.run(
            "UPDATE Sales SET PaidAmount = round(PaidAmount + $1, 2), PaymentStatus = $2 WHERE SaleID = $3 AND NOT IsVoided AND PaymentStatus='Pending'",
            [applied / 100, applied === Number(sale.due) ? 'Completed' : 'Pending', sale.saleId]
          )
          if (update.rowCount !== 1) throw new Error('Repayment lost sale lock')
          remaining -= applied
        }
        await auditService.log('DEBT_PAYMENT', 'Customer', `Received cash payment of ${amount.toFixed(2)}; applied to oldest outstanding bills.`, userId, String(customerId), tx)
        return (totalDue - cents(amount)) / 100
      })
      return { success: true, message: 'Payment recorded against the oldest outstanding bills.', data: { amountToBePaid } }
    } catch (error) {
      logger.error('Account payment failed')
      return { success: false, message: publicErrorMessage(error, 'Check repayment status before starting a new payment.') }
    }
  },
  getOutstanding: async () => {
    try {
      const rows = await all(`
        SELECT
          c.CustomerID AS "customerId",
          c.AccountNumber AS "customerAccountNumber",
          c.FullName AS "customerName",
          c.FatherName AS "customerFatherName",
          c.Phone AS "customerPhone",
          COUNT(s.SaleID) AS "invoiceCount",
          round(SUM(s.NetTotal), 2) AS "totalAmount",
          round(SUM(s.PaidAmount - s.ChangeAmount), 2) AS "paidAmount",
          round(SUM(s.NetTotal - (s.PaidAmount - s.ChangeAmount)), 2) AS "amountToBePaid",
          MAX(s.SaleDate) AS "lastSaleDate"
        FROM Sales s
        JOIN Customers c ON s.CustomerID = c.CustomerID
        WHERE s.IsVoided = false
          AND s.PaymentStatus = 'Pending'
          AND round(s.NetTotal - (s.PaidAmount - s.ChangeAmount), 2) > 0
          AND c.IsActive = true
        GROUP BY c.CustomerID, c.AccountNumber, c.FullName, c.FatherName, c.Phone
        ORDER BY "amountToBePaid" DESC, "lastSaleDate" DESC
      `)

      return { success: true, message: '', data: rows }
    } catch (error) {
      logger.error('Error fetching customer debts')
      return { success: false, message: publicErrorMessage(error), data: [] }
    }
  }
}
