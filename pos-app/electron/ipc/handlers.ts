import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { IPC, type User, type UserRole } from '../../shared/types'
import { get } from '../database/database'
import { authService } from '../services/authService'
import { productService } from '../services/productService'
import { saleService } from '../services/saleService'
import { stockService } from '../services/stockService'
import { debtService } from '../services/debtService'
import { reportService } from '../services/reportService'
import { auditService } from '../services/auditService'
import { userService } from '../services/userService'
import { settingsService } from '../services/settingsService'
import { backupService } from '../services/backupService'
import { endSession, requireRole, requireSession, startSession } from '../security/session'
import { PublicError, publicErrorMessage } from '../utils/safeErrors'
import { logger } from '../utils/logger'

import { isAllowedRendererUrl } from '../security/renderer'

// Reject malformed structured-clone values before queuing or hashing them.
function bounded(args: unknown[]) {
  let budget = 16000
  let characters = 0
  function visit(value: unknown, depth: number): boolean {
    if (--budget < 0 || depth > 5) return false
    if (value == null || typeof value === 'boolean') return true
    if (typeof value === 'number') return Number.isFinite(value)
    if (typeof value === 'string') return value.length <= 1000 && !value.includes('\0') && (characters += value.length) <= 300000
    if (Array.isArray(value)) return value.length <= 1000 && value.every(v=>visit(v,depth+1))
    if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return false
    const entries = Object.entries(value)
    return entries.length <= 64 && entries.every(([key,v]) =>
      /^[a-zA-Z][a-zA-Z0-9]{0,63}$/.test(key) && key !== 'constructor' && visit(v,depth+1))
  }
  return args.length <= 5 && visit(args,0)
}

function identifier(value: unknown) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 2147483647)
    throw new PublicError('Invalid identifier.')
  return value
}

function text(value: unknown) {
  if (typeof value !== 'string') throw new PublicError('Text expected.')
  return value
}

let trustedWindow: BrowserWindow
let pendingRequests = 0
let requestQueue = Promise.resolve<unknown>(undefined)

function handle(channel: string, listener: (event: IpcMainInvokeEvent, ...args: any[]) => any) {
  ipcMain.handle(channel, (event, ...args) => {
    if (event.sender !== trustedWindow.webContents || event.senderFrame !== event.sender.mainFrame || !isAllowedRendererUrl(event.senderFrame.url)) {
      return { success: false, message: 'This window is not authorized.' }
    }
    if (!bounded(args)) return {success:false,message:'Invalid request.'}
    if (backupService.isRestoring()) return { success: false, message: 'Restore in progress. Please wait.' }
    if (pendingRequests >= 64) return { success: false, message: 'Too many requests. Please wait.' }
    pendingRequests++
    const result = requestQueue.then(() => safelyInvoke(() => listener(event, ...args)))
    requestQueue = result.catch(() => undefined).finally(() => { pendingRequests-- })
    return result
  })
}

type Handler<T> = (user?: User) => T | Promise<T>

async function getSessionTimeoutMinutes() {
  try {
    const row = await get("SELECT SettingValue FROM Settings WHERE SettingKey = 'SessionTimeoutMinutes'") as any
    const timeout = Number(row?.settingvalue || 30)
    return Number.isInteger(timeout) ? timeout : 30
  } catch {
    return 30
  }
}

async function safelyInvoke<T>(handler: Handler<T>) {
  try {
    return await handler()
  } catch (error) {
    logger.error('IPC handler failed')
    return { success: false, message: publicErrorMessage(error), code: error instanceof PublicError && /sign in again/i.test(error.message) ? 'SESSION_EXPIRED' : undefined }
  }
}

function handlePublic<T>(channel: string, handler: Handler<T>) {
  handle(channel, () => safelyInvoke(handler))
}

function handleAuthenticated<T>(channel: string, handler: Handler<T>) {
  handle(channel, () => safelyInvoke(async () => handler(await requireSession())))
}

function handleRole<T>(channel: string, roles: UserRole[], handler: Handler<T>) {
  handle(channel, () => safelyInvoke(async () => handler(await requireRole(roles))))
}

function checkoutProducts(response: any, user: User) {
  if (user.roleName === 'Admin' || !response?.success) return response
  const keys = new Set(['productId','productName','categoryId','categoryName','brand','barcode','sellingPrice',
    'stockQuantity','isActive','isLowStock','reorderLevel'])
  const redact = (product: Record<string, unknown>) => Object.fromEntries(Object.entries(product).filter(([k])=>keys.has(k)))
  return { ...response, data: Array.isArray(response.data) ? response.data.map(redact) : response.data ? redact(response.data) : response.data }
}

export function registerIpcHandlers(window: BrowserWindow) {
  trustedWindow = window
  // Auth
  handlePublic(IPC.AUTH_SESSION_STATUS, async () => ({ success: true, data: await requireSession(false) }))
  handlePublic(IPC.AUTH_SETUP_STATUS, () => authService.getSetupStatus())
  handle(IPC.AUTH_CREATE_INITIAL_ADMIN, (_, req) =>
    safelyInvoke(() => authService.createInitialAdmin({
      username: text(req?.username),
      fullName: text(req?.fullName),
      plainPassword: text(req?.plainPassword)
    }))
  )
  handle(IPC.AUTH_LOGIN, (_, req) =>
    safelyInvoke(async () => {
      const response = await authService.login({
        username: text(req?.username),
        password: text(req?.password)
      })

      if (response.success && response.user) {
        startSession(response.user, await getSessionTimeoutMinutes(), response.authVersion)
      }

      return {success:response.success, message:response.message, user:response.user}
    })
  )
  handlePublic(IPC.AUTH_LOGOUT, () => {
    endSession()
    return { success: true, message: 'Signed out successfully.' }
  })
  handle(IPC.AUTH_CHANGE_PASSWORD, (_, _userId, currentPlain, newPlain) =>
    safelyInvoke(async () => {
      const user = await requireSession()
      return userService.changePassword(user.userId, text(currentPlain), text(newPlain))
    })
  )

  // Products
  handleAuthenticated(IPC.PRODUCTS_GET_ALL, async user => checkoutProducts(await productService.getAll(), user!))
  handle(IPC.PRODUCTS_SEARCH, (_, term) =>
    safelyInvoke(async () => {
      const user = await requireSession()
      return checkoutProducts(await productService.search(text(term)), user)
    })
  )
  handle(IPC.PRODUCTS_GET_BY_ID, (_, id) =>
    safelyInvoke(async () => {
      const user = await requireSession()
      return checkoutProducts(await productService.getById(identifier(id)), user)
    })
  )
  handle(IPC.PRODUCTS_CREATE, (_, req) =>
    safelyInvoke(async () => {
      const user = await requireRole(['Admin'])
      return productService.create(req, user.userId)
    })
  )
  handle(IPC.PRODUCTS_UPDATE, (_, req) =>
    safelyInvoke(async () => {
      const user = await requireRole(['Admin'])
      return productService.update(req, user.userId)
    })
  )
  handle(IPC.PRODUCTS_DEACTIVATE, (_, productId) =>
    safelyInvoke(async () => {
      const user = await requireRole(['Admin'])
      return productService.deactivate(identifier(productId), user.userId)
    })
  )
  handle(IPC.PRODUCTS_ACTIVATE, (_, productId) =>
    safelyInvoke(async () => {
      const user = await requireRole(['Admin'])
      return productService.activate(identifier(productId), user.userId)
    })
  )
  handleRole(IPC.PRODUCTS_LOW_STOCK, ['Admin'], () => productService.getLowStock())
  handleAuthenticated(IPC.CATEGORIES_GET_ALL, () => productService.getAllCategories())

  // Sales
  handle(IPC.SALES_COMPLETE, (_, req) =>
    safelyInvoke(async () => {
      const user = await requireRole(['Admin', 'Cashier'])
      return saleService.completeSale({ ...req, userId: user.userId })
    })
  )
  handleAuthenticated(IPC.SALES_GET_TODAY, user => saleService.getTodaySales(user!.roleName === 'Admin' ? undefined : user!.userId))
  handle(IPC.SALES_GET_BY_INVOICE, (_, invoice) =>
    safelyInvoke(async () => {
      const user = await requireSession()
      return saleService.getByInvoice(text(invoice), user.roleName === 'Admin' ? undefined : user.userId)
    })
  )
  handle(IPC.SALES_GET_RANGE, (_, start, end) =>
    safelyInvoke(async () => {
      await requireRole(['Admin'])
      return saleService.getRange(text(start), text(end))
    })
  )
  handle(IPC.SALES_VOID, (_, saleId, _userId, reason, operationId) =>
    safelyInvoke(async () => {
      const user = await requireRole(['Admin'])
      return saleService.voidSale(identifier(saleId), user.userId, text(reason), operationId)
    })
  )

  // Debts / customer dues
  handleRole(IPC.DEBTS_GET_ALL, ['Admin'], () => debtService.getOutstanding())

  handle(IPC.DEBTS_RECORD_PAYMENT, (_, customerId, amount, operationId) => safelyInvoke(async () => {
    const user = await requireRole(['Admin'])
    return debtService.recordPayment(identifier(customerId), amount, user.userId, operationId)
  }))

  // Stock
  handleRole(IPC.STOCK_GET_PRODUCTS, ['Admin'], () => productService.getAllForStock())
  handle(IPC.STOCK_ADJUST, (_, req) =>
    safelyInvoke(async () => {
      const user = await requireRole(['Admin'])
      return stockService.adjustStock({ ...req, userId: user.userId })
    })
  )
  handle(IPC.STOCK_HISTORY, (_, productId) =>
    safelyInvoke(async () => {
      await requireRole(['Admin'])
      return stockService.getHistory(identifier(productId))
    })
  )

  // Reports
  handleRole(IPC.REPORTS_DASHBOARD, ['Admin'], () => reportService.getDashboard())
  handle(IPC.REPORTS_DAILY, (_, start, end) =>
    safelyInvoke(async () => {
      await requireRole(['Admin'])
      return reportService.getDailyReport(text(start), text(end))
    })
  )
  handle(IPC.REPORTS_PRODUCTS, (_, start, end) =>
    safelyInvoke(async () => {
      await requireRole(['Admin'])
      return reportService.getProductReport(text(start), text(end))
    })
  )
  handle(IPC.REPORTS_CASHIERS, (_, start, end) =>
    safelyInvoke(async () => {
      await requireRole(['Admin'])
      return reportService.getCashierReport(text(start), text(end))
    })
  )
  handle(IPC.REPORTS_EXPORT_PDF, (event, start, end) =>
    safelyInvoke(async () => {
      const user = await requireRole(['Admin'])
      await auditService.log('EXPORT_PDF_REQUESTED','Report','Administrator requested export',user.userId)
      const result = await reportService.exportSalesPdf(text(start), text(end), BrowserWindow.fromWebContents(event.sender))
      if (result.success) await auditService.log('EXPORT_PDF_SAVED','Report','Export saved',user.userId)
      return {success:result.success,message:result.message}
    })
  )
  handle(IPC.REPORTS_EXPORT_EXCEL, (event) =>
    safelyInvoke(async () => {
      const user = await requireRole(['Admin'])
      await auditService.log('EXPORT_WORKBOOK_REQUESTED','Report','Administrator requested export',user.userId)
      const result = await reportService.exportDataExcel(BrowserWindow.fromWebContents(event.sender))
      if (result.success) await auditService.log('EXPORT_WORKBOOK_SAVED','Report','Export saved',user.userId)
      return {success:result.success,message:result.message}
    })
  )

  // Users
  handleRole(IPC.USERS_GET_ALL, ['Admin'], () => userService.getAllUsers())
  handle(IPC.USERS_CREATE, (_, req) =>
    safelyInvoke(async () => {
      const user = await requireRole(['Admin'])
      return userService.create(req, user.userId)
    })
  )
  handle(IPC.USERS_UPDATE, (_, req) =>
    safelyInvoke(async () => {
      const user = await requireRole(['Admin'])
      return userService.update(req, user.userId)
    })
  )
  handle(IPC.USERS_UNLOCK, (_, targetId) =>
    safelyInvoke(async () => {
      const user = await requireRole(['Admin'])
      return userService.unlock(identifier(targetId), user.userId)
    })
  )
  handleRole(IPC.ROLES_GET_ALL, ['Admin'], () => userService.getAllRoles())

  // Audit
  handle(IPC.AUDIT_GET_LOGS, (_, limit) =>
    safelyInvoke(async () => {
      await requireRole(['Admin'])
      return auditService.getLogs(limit === undefined ? 100 : identifier(limit))
    })
  )

  // Settings
  handleAuthenticated(IPC.SETTINGS_GET_ALL, async user => {
    const result = await settingsService.getAll()
    const visible = ['ShopName','ShopAddress','ShopPhone','ShopEmail','Currency','CurrencySymbol','TaxPercent',
      'ReceiptHeaderMessage','ReceiptFooterMessage','ReceiptShowPhone','ReceiptShowAddress','CashierMaxDiscountPercent']
    return user?.roleName === 'Admin' ? result : {...result,data:Object.fromEntries(Object.entries(result.data).filter(([k])=>visible.includes(k)))}
  })
  handle(IPC.SETTINGS_SET, (_, req) =>
    safelyInvoke(async () => {
      const user = await requireRole(['Admin'])
      return settingsService.updateAll(req, user.userId)
    })
  )

  // Backup
  handle(IPC.BACKUP_CREATE, () =>
    safelyInvoke(async () => {
      const user = await requireRole(['Admin'])
      return backupService.createBackup(user.userId, false)
    })
  )
  handle(IPC.BACKUP_RESTORE, (_, backupPath) =>
    safelyInvoke(async () => {
      const user = await requireRole(['Admin'])
      const response = await backupService.restoreBackup(text(backupPath), user.userId)
      if (response.success) endSession()
      return response
    })
  )
  handle(IPC.BACKUP_RESTORE_FROM_FILE, (event) =>
    safelyInvoke(async () => {
      const user = await requireRole(['Admin'])
      const response = await backupService.restoreFromFile(user.userId, BrowserWindow.fromWebContents(event.sender))
      if (response.success) endSession()
      return response
    })
  )
  handle(IPC.BACKUP_VERIFY, (_, backupPath) =>
    safelyInvoke(async () => {
      await requireRole(['Admin'])
      return await backupService.verifyBackup(text(backupPath))
    })
  )
  handleRole(IPC.BACKUP_HISTORY, ['Admin'], () => backupService.getHistory())
  // Product backups
  handle(IPC.PRODUCT_BACKUPS_GET, (_, productId) =>
    safelyInvoke(async () => {
      await requireRole(['Admin'])
      return await backupService.getProductBackups(productId !== undefined ? identifier(productId) : undefined)
    })
  )
  handle(IPC.PRODUCT_BACKUP_READ, (_, filePath) =>
    safelyInvoke(async () => {
      await requireRole(['Admin'])
      return await backupService.readProductBackupFile(text(filePath))
    })
  )
}
