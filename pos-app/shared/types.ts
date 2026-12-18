// ─────────────────────────────────────────────────────────────────────────────
// Shared TypeScript types — used by BOTH Electron main process and React renderer
// via the contextBridge IPC contract.
// ─────────────────────────────────────────────────────────────────────────────

export type UserRole = 'Admin' | 'Cashier'
export type AccountStatus = 'Active' | 'Inactive' | 'Locked'
export type TransactionType = 'Sale' | 'Purchase' | 'Adjustment' | 'Return' | 'Void'
export type PaymentMethod = 'Cash' | 'Card' | 'MobilePayment' | 'Cheque' | 'Other'
export type PaymentStatus = 'Pending' | 'Completed' | 'Refunded' | 'Voided'

// ── Entities ─────────────────────────────────────────────────────────────────

export interface Role {
  roleId: number
  roleName: UserRole
}

export interface AccessScope {tenantId:number;branchId:number;business:string;branch:string;role:string;zone:string;profile?: string;restaurant?: boolean}
export interface User {
  activeScope?:AccessScope
  scopes?:AccessScope[]
  permissions?:string[]
  userId: number
  username: string
  fullName: string
  roleId: number
  roleName?: UserRole
  status: AccountStatus
  failedLoginAttempts: number
  lastLoginAt?: string
  createdAt: string
}

export interface Category {
  categoryId: number
  categoryName: string
  description?: string
  isActive: boolean
}

export interface Product {
  version: string
  productId: number
  productName: string
  categoryId: number
  categoryName?: string
  brand?: string
  barcode?: string
  purchasePrice: number
  sellingPrice: number
  stockQuantity: number
  stockCost?: number
  stockRetailValue?: number
  stockProfitPotential?: number
  reorderLevel: number
  isActive: boolean
  isLowStock?: boolean
  createdAt: string
  updatedAt: string
}

export interface Sale {
  saleId: number
  invoiceNumber: string
  userId: number
  cashierName?: string
  customerId?: number
  saleDate: string
  subTotal: number
  discountAmount: number
  discountPercent: number
  taxAmount: number
  netTotal: number
  paidAmount: number
  changeAmount: number
  paymentStatus: PaymentStatus
  isVoided: boolean
  items?: SaleItem[]
  payments?: Payment[]
}

export interface SaleItem {
  saleItemId: number
  saleId: number
  productId: number
  productName: string
  quantity: number
  unitPrice: number
  unitCost?: number
  lineDiscount: number
  lineTotal: number
}

export interface Payment {
  paymentId: number
  saleId: number
  paymentMethod: PaymentMethod
  amount: number
  paymentDate: string
  referenceNo?: string
}

export interface InventoryTransaction {
  inventoryTransactionId: number
  productId: number
  productName?: string
  transactionType: TransactionType
  quantityChange: number
  oldStock: number
  newStock: number
  userId: number
  userName?: string
  reason?: string
  saleId?: number
  createdAt: string
}

export interface AuditLog {
  auditLogId: number
  userId?: number
  userName?: string
  action: string
  entityName: string
  entityId?: string
  description: string
  deviceName: string
  createdAt: string
}

export interface BackupLog {
  backupId: number
  backupPath: string
  fileSizeBytes: number
  backupDate: string
  createdByUserId?: number
  createdBy?: string
  status: 'Success' | 'Failed'
  errorMessage?: string
  isAutomatic: boolean
  checksumSha256?: string
  metadataPath?: string
  verifiedAt?: string
  lastRestoredAt?: string
}

// ── DTOs / Request-Response types ────────────────────────────────────────────

export interface LoginRequest {
  username: string
  password: string
}

export interface LoginResponse {
  success: boolean
  message: string
  user?: User
}

export interface InitialAdminRequest {
  username: string
  fullName: string
  plainPassword: string
}

export interface CartItem {
  productId: number
  productName: string
  unitPrice: number
  quantity: number
  lineDiscount: number
  availableStock: number
  lineTotal: number
}

export interface CompleteSaleRequest {
  operationId: string
  userId: number
  customerId?: number
  customerAccountNumber?: string
  customerName?: string
  customerFatherName?: string
  customerPhone?: string
  customerEmail?: string
  cartItems: CartItem[]
  discountPercent: number
  discountAmount: number
  taxPercent: number
  paidAmount: number
  paymentMethod: PaymentMethod
  paymentReference?: string
  notes?: string
}

export interface SaleResult {
  items?: Pick<CartItem, 'productId' | 'productName' | 'unitPrice' | 'quantity' | 'lineTotal'>[]
  paidAmount?: number
  createdAt?: string
  taxAmount?: number
  discountAmount?: number
  subTotal?: number
  success: boolean
  message: string
  saleId?: number
  invoiceNumber?: string
  netTotal?: number
  changeAmount?: number
  amountDue?: number
  paymentStatus?: PaymentStatus
  customerId?: number
  customerAccountNumber?: string
}

export interface DebtSummary {
  customerId: number
  customerAccountNumber?: string
  customerName: string
  customerFatherName?: string
  customerPhone?: string
  invoiceCount: number
  totalAmount: number
  paidAmount: number
  amountToBePaid: number
  lastSaleDate: string
}

export interface CreateProductRequest {
  productName: string
  categoryId: number
  brand?: string
  barcode?: string
  purchasePrice: number
  sellingPrice: number
  stockQuantity: number
  reorderLevel: number
}

export interface UpdateProductRequest extends CreateProductRequest {
  expectedVersion: string
  productId: number
  isActive: boolean
}

export interface CreateUserRequest {
  username: string
  plainPassword: string
  fullName: string
  roleId: number
}

export interface UpdateUserRequest {
  userId: number
  fullName: string
  roleId: number
  status: AccountStatus
}

export interface StockAdjustmentRequest {
  operationId: string
  productId: number
  quantityChange: number
  reason: string
  userId: number
}

export interface ServiceResult {
  success: boolean
  message: string
}

// ── Dashboard / Report types ──────────────────────────────────────────────────

export interface DashboardData {
  todayRevenue: number
  todayNetSales: number
  todayOutstanding: number
  todayTransactions: number
  totalProducts: number
  lowStockCount: number
  recentSales: RecentSale[]
  lowStockItems: LowStockItem[]
}

export interface RecentSale {
  invoiceNumber: string
  cashierName: string
  saleDate: string
  netTotal: number
}

export interface LowStockItem {
  productName: string
  categoryName: string
  stockQuantity: number
  reorderLevel: number
}

export interface DailySalesReport {
  date: string
  transactionCount: number
  totalRevenue: number
  totalDiscount: number
  totalTax: number
  netRevenue: number
  itemsSold: number
  totalCost: number
  grossProfit: number
  profitMargin: number
}

export interface ProductSalesReport {
  productId: number
  productName: string
  categoryName: string
  totalQuantitySold: number
  grossRevenue: number
  totalRevenue: number
  totalDiscount: number
  totalCost: number
  grossProfit: number
  profitMargin: number
}

export interface CashierSalesReport {
  userId: number
  cashierName: string
  transactionCount: number
  totalRevenue: number
  totalDiscount: number
  collectedAmount: number
  outstandingAmount: number
  totalCost: number
  grossProfit: number
}

export interface DetailedSaleReport {
  saleId: number
  invoiceNumber: string
  userId: number
  customerId?: number
  customerName?: string
  customerPhone?: string
  cashierName: string
  saleDate: string
  itemCount: number
  itemsSold: number
  itemSummary?: string
  subTotal: number
  discountAmount: number
  discountPercent: number
  taxAmount: number
  netTotal: number
  paidAmount: number
  changeAmount: number
  amountDue: number
  paymentStatus: PaymentStatus
  paymentMethods: string
  tenderedAmount: number
  collectedAmount: number
  totalCost: number
  grossProfit: number
  isVoided: boolean
}

export interface DiscountReport {
  invoiceNumber: string
  cashierName: string
  saleDate: string
  subTotal: number
  discountPercent: number
  discountAmount: number
  netTotal: number
}

// ── IPC Channel names (type-safe contract) ───────────────────────────────────
export const restaurantIPC = {
  REST_CONFIG:'restaurant:config',
  REST_CONFIGURE:'restaurant:configure',
  REST_MENU:'restaurant:menu',
  REST_MENU_SAVE:'restaurant:menu_save',
  REST_CATEGORY_SAVE:'restaurant:category_save',
  REST_ITEM_SAVE:'restaurant:item_save',
  REST_GROUP_SAVE:'restaurant:group_save',
  REST_OPTION_SAVE:'restaurant:option_save',
  REST_STATION_SAVE:'restaurant:station_save',
  REST_STOCK:'restaurant:stock',
  REST_INGREDIENT_SAVE:'restaurant:ingredient_save',
  REST_STOCK_MOVE:'restaurant:stock_move',
  REST_WASTE:'restaurant:waste',
  REST_RECIPE:'restaurant:recipe',
  REST_RECIPE_SAVE:'restaurant:recipe_save',
  REST_ROOM:'restaurant:room',
  REST_TABLE_SAVE:'restaurant:table_save',
  REST_CLEAN:'restaurant:clean',
  REST_SESSION_OPEN:'restaurant:session_open',
  REST_SESSION_SEAT:'restaurant:session_seat',
  REST_SESSION_ASSIGN:'restaurant:session_assign',
  REST_SERVICE:'restaurant:service',
  REST_SESSION_DEPART:'restaurant:session_depart',
  REST_SESSION_CLOSE:'restaurant:session_close',
  REST_ORDERS:'restaurant:orders',
  REST_ORDER_CREATE:'restaurant:order_create',
  REST_ORDER_ADD:'restaurant:order_add',
  REST_ORDER_SUBMIT:'restaurant:order_submit',
  REST_ITEM_CANCEL:'restaurant:item_cancel',
  REST_KITCHEN:'restaurant:kitchen',
  REST_KITCHEN_STEP:'restaurant:kitchen_step',
  REST_DELIVERY:'restaurant:delivery',
  REST_DELIVERY_CORRECT:'restaurant:delivery_correct',
  REST_BILLS:'restaurant:bills',
  REST_BILL_QUOTE:'restaurant:bill_quote',
  REST_BILL_ISSUE:'restaurant:bill_issue',
  REST_PAYMENT:'restaurant:payment',
  REST_REPORT:'restaurant:report',
  REST_TWIN:'restaurant:twin',
  REST_FLOOR_SAVE:'restaurant:floor_save',
  REST_ZONE_SAVE:'restaurant:zone_save',
  REST_LAYOUT_DRAFT:'restaurant:layout_draft',
  REST_LAYOUT_PUBLISH:'restaurant:layout_publish',
  REST_LAYOUT_VERSIONS:'restaurant:layout_versions',
  REST_LAYOUT_RESTORE:'restaurant:layout_restore',
  REST_COMBINATION_SAVE:'restaurant:combination_save',
  REST_ADJACENCY_SAVE:'restaurant:adjacency_save',
  REST_TABLE_SERVICE:'restaurant:table_service',
  REST_BOOKING_SETUP:'restaurant:booking_setup',
  REST_BOOKING_POLICY_SAVE:'restaurant:booking_policy_save',
  REST_HOURS_SAVE:'restaurant:hours_save',
  REST_CALENDAR_SAVE:'restaurant:calendar_save',
  REST_TABLE_BLOCK:'restaurant:table_block',
  REST_AVAILABILITY:'restaurant:availability',
  REST_RESERVATIONS:'restaurant:reservations',
  REST_RESERVATION:'restaurant:reservation',
  REST_RESERVATION_BOOK:'restaurant:reservation_book',
  REST_RESERVATION_CONFIRM:'restaurant:reservation_confirm',
  REST_RESERVATION_MODIFY:'restaurant:reservation_modify',
  REST_RESERVATION_CANCEL:'restaurant:reservation_cancel',
  REST_RESERVATION_ARRIVE:'restaurant:reservation_arrive',
  REST_RESERVATION_SEAT:'restaurant:reservation_seat',
  REST_RESERVATION_NO_SHOW:'restaurant:reservation_no_show',
  REST_WAITLIST:'restaurant:waitlist',
  REST_WAITLIST_JOIN:'restaurant:waitlist_join',
  REST_WAITLIST_OFFER:'restaurant:waitlist_offer',
  REST_WAITLIST_ACCEPT:'restaurant:waitlist_accept',
  REST_WAITLIST_END:'restaurant:waitlist_end',
  REST_GUEST_AVAILABILITY:'restaurant:guest_availability',
  REST_GUEST_HOLD:'restaurant:guest_hold',
  REST_GUEST_CONFIRM:'restaurant:guest_confirm',
  REST_GUEST_LOOKUP:'restaurant:guest_lookup',
  REST_GUEST_CANCEL:'restaurant:guest_cancel',
  REST_GUEST_WAITLIST:'restaurant:guest_waitlist',
  REST_RETENTION:'restaurant:retention',
  REST_RETENTION_SAVE:'restaurant:retention_save',
  REST_RETENTION_APPLY:'restaurant:retention_apply',
  REST_ERASE_GUEST:'restaurant:erase_guest',
} as const
export const managementIPC = {
  ...restaurantIPC,
  TENANT_INFO:'workspace:tenant_info',
  TENANT_EDIT:'workspace:tenant_edit',
  PROPERTIES_LIST:'workspace:properties_list',
  PROPERTY_ADD:'workspace:property_add',
  PROPERTY_EDIT:'workspace:property_edit',
  BRANCH_LIST:'workspace:branch_list',
  BRANCH_ADD:'workspace:branch_add',
  BRANCH_EDIT:'workspace:branch_edit',
  MEMBERSHIPS:'workspace:memberships',
  MEMBERSHIP_SET:'workspace:membership_set',
  PERMISSIONS:'workspace:permissions',
  ACCESS_ROLES:'workspace:access_roles',
  ROLE_SAVE:'workspace:role_save',
  CONFIG:'workspace:config',
  PREFERENCES:'workspace:preferences',
  DEVICES:'workspace:devices',
  DEVICE_ADD:'workspace:device_add',
  DEVICE_REVOKE:'workspace:device_revoke',
  DEVICE_SEEN:'workspace:device_seen',
  CATALOGUE:'workspace:catalogue',
  CATEGORY_CREATE:'workspace:category_create',
  SCOPES:'workspace:scopes',
} as const
export type ManagementOperation=keyof typeof managementIPC
export const IPC = {
  ...managementIPC,
  SCOPE_SWITCH:'auth:switch-scope',
  AUTH_SESSION_STATUS: 'auth:session-status',
  AUTH_SETUP_STATUS: 'auth:setupStatus',
  AUTH_CREATE_INITIAL_ADMIN: 'auth:createInitialAdmin',
  AUTH_LOGIN: 'auth:login',
  AUTH_LOGOUT: 'auth:logout',
  AUTH_CHANGE_PASSWORD: 'auth:changePassword',

  PRODUCTS_GET_ALL: 'products:getAll',
  PRODUCTS_SEARCH: 'products:search',
  PRODUCTS_GET_BY_ID: 'products:getById',
  PRODUCTS_CREATE: 'products:create',
  PRODUCTS_UPDATE: 'products:update',
  PRODUCTS_DEACTIVATE: 'products:deactivate',
  PRODUCTS_ACTIVATE: 'products:activate',
  PRODUCTS_LOW_STOCK: 'products:lowStock',
  CATEGORIES_GET_ALL: 'categories:getAll',

  SALES_COMPLETE: 'sales:complete',
  SALES_GET_TODAY: 'sales:getToday',
  SALES_GET_BY_INVOICE: 'sales:getByInvoice',
  SALES_GET_RANGE: 'sales:getRange',
  SALES_VOID: 'sales:void',

  DEBTS_RECORD_PAYMENT: 'debts:record-payment',
  DEBTS_GET_ALL: 'debts:getAll',

  STOCK_GET_PRODUCTS: 'stock:getProducts',
  STOCK_ADJUST: 'stock:adjust',
  STOCK_HISTORY: 'stock:history',

  REPORTS_DASHBOARD: 'reports:dashboard',
  REPORTS_DAILY: 'reports:daily',
  REPORTS_PRODUCTS: 'reports:products',
  REPORTS_CASHIERS: 'reports:cashiers',
  REPORTS_EXPORT_PDF: 'reports:exportPdf',
  REPORTS_EXPORT_EXCEL: 'reports:exportExcel',

  USERS_GET_ALL: 'users:getAll',
  USERS_CREATE: 'users:create',
  USERS_UPDATE: 'users:update',
  USERS_UNLOCK: 'users:unlock',
  ROLES_GET_ALL: 'roles:getAll',

  AUDIT_GET_LOGS: 'audit:getLogs',

  BACKUP_CREATE: 'backup:create',
  BACKUP_RESTORE: 'backup:restore',
  BACKUP_RESTORE_FROM_FILE: 'backup:restoreFromFile',
  BACKUP_VERIFY: 'backup:verify',
  BACKUP_HISTORY: 'backup:history',
  PRODUCT_BACKUPS_GET: 'productBackups:getByProduct',
  PRODUCT_BACKUP_READ: 'productBackups:readFile',

  SETTINGS_GET_ALL: 'settings:getAll',
  SETTINGS_SET: 'settings:set',
} as const
