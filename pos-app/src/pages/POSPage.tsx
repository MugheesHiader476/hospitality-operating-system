import {Field,Button,Confirm} from '../design/primitives'
import {Access} from '../features/Access'
import {Shell} from '../features/Shell'
import {Overview} from '../features/Overview'
import {Catalogue} from '../features/Catalogue'
import {Administration} from '../features/Administration'
import {NoticeBar} from './management/shared'
import {LayoutDashboard, Building2, Fingerprint, Boxes, Laptop, ScrollText, ArrowRight, UtensilsCrossed, ChefHat, BookOpen, Wheat, Store, Map as MapIcon, CalendarClock, Globe} from 'lucide-react'
import {Reservations} from '../features/restaurant/Reservations'
import {GuestBooking} from '../features/restaurant/GuestBooking'
import {FloorPlan} from '../features/restaurant/Twin'
import {ServiceFloor} from '../features/restaurant/Service'
import {KitchenDisplay} from '../features/restaurant/Kitchen'
import {MenuManager, IngredientStock, RestaurantSetup} from '../features/restaurant/Catalog'
import { BillView, currency } from './Receipt'
import { printReceipt } from './printReceipt'
import { cents, rate, totals } from '../../shared/money'
import { AccountScreen } from './management/AccountScreen'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BarChart3,
  ChevronRight,
  CreditCard,
  Minus,
  Package,
  Plus,
  Printer,
  Search,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Trash2,
  Users,
  ArchiveRestore,
} from 'lucide-react'
import type {
  CompleteSaleRequest,
  DashboardData,
  InitialAdminRequest,
  PaymentStatus,
  SaleResult,
  User
} from '../../shared/types'
import {
  DebtsScreen,
  ProductsScreen,
  ReportsScreen,
  BackupScreen,
  SettingsScreen,
  StockScreen,
  UsersScreen
} from './ManagementScreens'

type ProductCard = {
  id: number
  name: string
  brand?: string
  category: string
  price: number
  stock: number
}

export type CartLine = ProductCard & {
  quantity: number
}

type PurchaseStep = 'closed' | 'customer' | 'bill' | 'receipt'

type ReceiptSnapshot = {
  invoiceNumber: string
  customerId?: number
  customerAccountNumber?: string
  customerName: string
  customerFatherName: string
  customerPhone: string
  cashierName: string
  createdAt: string
  items: CartLine[]
  subtotal: number
  discountAmount: number
  discountPercent: number
  taxAmount: number
  taxPercent: number
  total: number
  paid: number
  changeDue: number
  amountDue: number
  paymentStatus: PaymentStatus
}

type Notice = {
  tone: 'success' | 'error' | 'info'
  text: string
}

export type StoreSettings = {
  ShopName: string
  ShopAddress: string
  ShopPhone: string
  ShopEmail: string
  TaxPercent?: string
  ReceiptHeaderMessage: string
  ReceiptFooterMessage: string
  ReceiptShowPhone: string
  ReceiptShowAddress: string
}

const defaultStoreSettings: StoreSettings = {
  ShopName: 'SecureStore POS',
  ShopAddress: 'Store address',
  ShopPhone: '',
  ShopEmail: '',
  ReceiptHeaderMessage: 'Original sale receipt',
  ReceiptFooterMessage: 'Thank you for shopping with us!',
  ReceiptShowPhone: 'true',
  ReceiptShowAddress: 'true'
}


const navItems = [
  { id:'overview',icon:LayoutDashboard,label:'Overview',adminOnly:true },
  { id:'service',icon:UtensilsCrossed,label:'Service floor',adminOnly:true },
  { id:'floorplan',icon:MapIcon,label:'Floor plan',adminOnly:true },
  { id:'reservations',icon:CalendarClock,label:'Reservations',adminOnly:true },
  { id:'guestbooking',icon:Globe,label:'Guest booking',adminOnly:true },
  { id:'kitchen',icon:ChefHat,label:'Kitchen',adminOnly:true },
  { id:'menu',icon:BookOpen,label:'Menu',adminOnly:true },
  { id:'ingredients',icon:Wheat,label:'Ingredients',adminOnly:true },
  { id:'restaurant',icon:Store,label:'Restaurant',adminOnly:true },
  { id: 'checkout', icon: ShoppingCart, label: 'Checkout', adminOnly: false },
  { id: 'products', icon: Package, label: 'Products', adminOnly: true },
  { id: 'stock', icon: Boxes, label: 'Stock', adminOnly: true },
  { id: 'backups', icon: ArchiveRestore, label: 'Backups', adminOnly: true },
  { id: 'debts', icon: CreditCard, label: 'Debts', adminOnly: true },
  { id: 'reports', icon: BarChart3, label: 'Reports', adminOnly: true },
  { id: 'users', icon: Users, label: 'Users', adminOnly: true },
  { id: 'settings', icon: Settings, label: 'Settings', adminOnly: true },
  { id:'business',icon:Building2,label:'Business',adminOnly:true },
  { id:'access',icon:Fingerprint,label:'Access',adminOnly:true },
  { id:'devices',icon:Laptop,label:'Devices',adminOnly:true },
  { id:'audit',icon:ScrollText,label:'Audit',adminOnly:true },
  { id: 'account', icon: ShieldCheck, label: 'My Account', adminOnly: false }
]

type ScreenId = (typeof navItems)[number]['id']

const roundMoney = (value: number) => Math.round(value * 100) / 100

function isValidMobileNumber(value: string) {
  const digits = value.replace(/\D/g, '')
  return digits.length >= 7 && digits.length <= 15
}

function unwrapData<T>(response: any, fallback: T): T {
  if (Array.isArray(response)) return response as T
  if (response?.data !== undefined) return response.data as T
  return fallback
}

function normalizeProduct(raw: any): ProductCard | null {
  const id = Number(raw?.productId ?? raw?.ProductID ?? raw?.id)
  const name = String(raw?.productName ?? raw?.ProductName ?? raw?.name ?? '').trim()
  const price = Number(raw?.sellingPrice ?? raw?.SellingPrice ?? raw?.price ?? 0)

  if (!id || !name || price <= 0) return null

  return {
    id,
    name,
    brand: raw?.brand ?? raw?.Brand,
    category: raw?.categoryName ?? raw?.CategoryName ?? raw?.category ?? 'General',
    price,
    stock: Number(raw?.stockQuantity ?? raw?.StockQuantity ?? raw?.stock ?? 0)
  }
}

function normalizeProducts(response: any, fallback: ProductCard[] = []): ProductCard[] {
  if (!response) return fallback
  if (response?.success === false) return []
  const rows = unwrapData<any[]>(response, [])
  const products = rows.map(normalizeProduct).filter(Boolean) as ProductCard[]
  return products
}

function validateCartAvailability(cart: CartLine[], activeProducts: ProductCard[]) {
  const byId = new Map(activeProducts.map((product) => [product.id, product]))

  for (const line of cart) {
    const product = byId.get(line.id)
    if (!product) return `${line.name} is inactive, deleted, or no longer available for checkout.`
    if (line.quantity > product.stock) return `${product.name} has only ${product.stock} in stock right now.`
  }

  return null
}

function isInteractiveElement(element: Element | null) {
  if (!element) return false
  if (element instanceof HTMLElement && element.isContentEditable) return true
  return ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(element.tagName)
}

function findScrollableAncestor(element: Element | null) {
  let current = element instanceof HTMLElement ? element : null
  while (current && current !== document.body) {
    const style = window.getComputedStyle(current)
    const canScroll = /(auto|scroll)/.test(`${style.overflowY}${style.overflow}`)
    if (canScroll && current.scrollHeight > current.clientHeight + 1) return current
    current = current.parentElement
  }
  return null
}

export default function POSPage({initialUser=null,browser=false}:{initialUser?:User|null;browser?:boolean}={}) {
  const [selected,setSelected]=useState<User|null>(initialUser)
  const [generation,reset]=useState(0)
  const [expired,mark]=useState(false)
  return <Terminal key={generation} initial={selected} expired={expired} browser={browser} onSwitch={(next,ended=false)=>{mark(ended);setSelected(next);reset(n=>n+1)}}/>
}

function Terminal({initial,onSwitch,expired,browser}:{initial:User|null;browser:boolean;onSwitch:(user:User|null,ended?:boolean)=>void;expired:boolean}){
  const [user, setUser] = useState<User | null>(initial)
  const [switching,setSwitching]=useState(false)
  async function switchBranch(branchId:number){
    const target=(choices??user?.scopes)?.find(entry=>entry.branchId===branchId)
    if(!target||switching||saleInFlight.current)return

    setSwitching(true)
    try{
      const result=await window.api?.switchScope({branchId,tenantId:target.tenantId})
      if(result?.success&&result.user?.activeScope?.tenantId===target.tenantId&&result.user.activeScope.branchId===branchId)onSwitch(result.user)
      else setNotice({tone:'error',text:result?.message||'Branch access denied.'})
    }catch{setNotice({tone:'error',text:'Unable to switch branches. Sign in again.'})}
    finally{setSwitching(false)}
  }
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [isSigningIn, setIsSigningIn] = useState(false)
  const intent = useRef<{payload:string,id:string} | null>(null)
  const saleInFlight = useRef(false)
  const [loginMessage, setLoginMessage] = useState(expired?'Your session ended. Sign in to continue.':'')
  const [loginMessageTone, setLoginMessageTone] = useState<'success' | 'error'>('error')
  const [setupChecked, setSetupChecked] = useState(false)
  const [setupRequired, setSetupRequired] = useState(false)
  const [setupForm, setSetupForm] = useState({
    username: 'admin',
    fullName: 'System Administrator',
    plainPassword: '',
    confirmPassword: ''
  })
  const [setupMessage, setSetupMessage] = useState('')
  const [isSettingUp, setIsSettingUp] = useState(false)
  const [products, setProducts] = useState<ProductCard[]>([])
  const [cart, setCart] = useState<CartLine[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<ProductCard[]>([])
  const [showSearchResults, setShowSearchResults] = useState(false)
  const [amountPaid, setAmountPaid] = useState('')
  const [customerAccountNumber, setCustomerAccountNumber] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerFatherName, setCustomerFatherName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [purchaseStep, setPurchaseStep] = useState<PurchaseStep>('closed')
  const [receipt, setReceipt] = useState<ReceiptSnapshot | null>(null)
  const [discountPercent, setDiscountPercent] = useState(0)
  const [taxPercent, setTaxPercent] = useState(0)
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(defaultStoreSettings)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [lastInvoice, setLastInvoice] = useState<string | null>(null)
  const [clock, setClock] = useState(() => new Date())
  const [activeScreen, setActiveScreen] = useState<ScreenId>('checkout')
  const searchSequence = useRef(0)
  const searchRef = useRef<HTMLDivElement>(null)
  const screenScrollRef = useRef<HTMLDivElement>(null)
  const checkoutScrollRef = useRef<HTMLElement>(null)
  const [choices,choose]=useState(initial?.scopes)
  const [loading,setLoading]=useState(true)
  const [pending,promptAction]=useState<{title:string;message:string;run:()=>void}|null>(null)
  const dirty=useRef(false)
  useEffect(()=>{
    const saved=()=>{dirty.current=false}
    window.addEventListener('pos:form-saved',saved)
    return ()=>window.removeEventListener('pos:form-saved',saved)
  },[])
  const guard=(title:string,run:()=>void,session=false)=>{
    if(dirty.current||session&&(cart.length||amountPaid||customerName||discountPercent)){
      promptAction({title,message:session?'Your current cart and unsaved changes will be discarded.':'Leave this screen and discard unsaved changes?',run})
    }else run()
  }
  const isAdmin = user?.roleName === 'Admin'
  const accessibleNavItems = useMemo(()=>{
    const permission:Record<ScreenId,string>={overview:'reports.view',business:'branch.manage',access:'membership.manage',devices:'device.manage',audit:'audit.view',checkout:'sales.create',account:'self',products:'products.edit',
      stock:'stock.view',backups:'backup.manage',debts:'accounts.view',reports:'reports.view',users:'users.manage',settings:'settings.manage',
      service:'restaurant.view',floorplan:'restaurant.view',reservations:'reservation.view',guestbooking:'booking.channel',kitchen:'kitchen.work',menu:'menu.manage',ingredients:'ingredient.manage',restaurant:'restaurant.view'}
    // Restaurant workspaces exist only for restaurant-profile branches; retail installations keep their original navigation.
    const restaurantScreens=['service','floorplan','reservations','guestbooking','kitchen','menu','ingredients','restaurant']
    return navItems.filter(item=>{
      if(restaurantScreens.includes(item.id)){
        if(!user?.activeScope?.restaurant||!user.permissions)return false
        if(item.id==='menu')return ['menu.manage','recipe.manage'].some(g=>user.permissions!.includes(g))
        if(item.id==='restaurant')return ['restaurant.report','restaurant.configure'].some(g=>user.permissions!.includes(g))
        return user.permissions.includes(permission[item.id])
      }
      if(['business','access','devices'].includes(item.id)&&!user?.activeScope)return false
      return user?.permissions?user.permissions.includes(permission[item.id]):!item.adminOnly||isAdmin
    })
  },[user,isAdmin])
  const visible=(id:ScreenId)=>accessibleNavItems.some(item=>item.id===id)

  const allowed=(grant:string)=>user?.permissions?.includes(grant)??isAdmin
  const gross = cart.reduce((sum,item) => sum + cents(item.price)*item.quantity,0)
  const subtotal = gross/100
  const preview = useMemo(() => {
    try { return totals(gross,rate(discountPercent),rate(taxPercent)) }
    catch { return null }
  },[gross,discountPercent,taxPercent])
  const discountAmount = (preview?.discount ?? 0)/100
  const taxAmount = (preview?.tax ?? 0)/100
  const total = (preview?.net ?? 0)/100
  const paid = Number(amountPaid || 0)
  const changeDue = roundMoney(Math.max(0, paid - total))
  const amountDue = roundMoney(Math.max(0, total - paid))
  const hasValidPaidAmount = !!preview && roundMoney(paid) === paid && amountPaid.trim().length > 0 && Number.isFinite(paid) && paid >= 0
  const isDebtSale = hasValidPaidAmount && amountDue > 0
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0)
  const hasValidCustomerPhone = isValidMobileNumber(customerPhone)
  const hasAccountDetails = customerName.trim().length > 0 && customerFatherName.trim().length > 0 && hasValidCustomerPhone
  const canComplete = cart.length > 0 && !isProcessing && hasValidPaidAmount && (!isDebtSale || hasAccountDetails)
  const missingBillItems = useMemo(() => {
    const missing: string[] = []
    if (cart.length === 0) missing.push('Add at least one product to the cart.')
    if (!amountPaid) missing.push('Enter the amount received.')
    if (amountPaid && (!Number.isFinite(paid) || paid < 0)) missing.push('Amount received cannot be negative.')
    if (hasValidPaidAmount && amountDue > 0) {
      if (!customerName.trim()) missing.push('Enter the account holder name.')
      if (!customerFatherName.trim()) missing.push('Enter the father name.')
      if (!customerPhone.trim()) {
        missing.push('Enter the mobile number.')
      } else if (!hasValidCustomerPhone) {
        missing.push('Enter a valid mobile number.')
      }
    }
    return missing
  }, [amountDue, amountPaid, cart.length, customerFatherName, customerName, customerPhone, hasValidCustomerPhone, hasValidPaidAmount, paid])

  const scrollElement = (element: HTMLElement | null, direction: 'up' | 'down') => {
    element?.scrollBy({
      top: direction === 'down' ? 420 : -420,
      behavior: 'auto'
    })
  }

  const scrollActiveScreen = (direction: 'up' | 'down') => {
    const modalScroll = document.querySelector<HTMLElement>('[data-scroll-region="modal"]')
    const activeScroll = modalScroll || screenScrollRef.current || checkoutScrollRef.current
    scrollElement(activeScroll, direction)
  }

  const getKeyboardScrollTarget = useCallback(() => {
    const activeElement = document.activeElement
    const focusedScroll = findScrollableAncestor(activeElement)
    if (focusedScroll) return focusedScroll
    const modalScroll = document.querySelector<HTMLElement>('[data-scroll-region="modal"]')
    return modalScroll || screenScrollRef.current || checkoutScrollRef.current
  }, [])

  const revision=useRef(0)
  const loadProducts = useCallback(async () => {
    const latest=++revision.current
    try {
      if ((!user?.permissions||user.permissions.includes('products.view')) && window.api?.getProducts) {
        const response = await window.api.getProducts()
        if(latest!==revision.current)return
        if (!response?.success) throw new Error(response?.message || 'Could not load products.')
        setProducts(normalizeProducts(response, []))
      }

      if ((user?.permissions?.includes('reports.view')??user?.roleName==='Admin') && window.api?.getDashboard) {
        const response = await window.api.getDashboard()
        if(latest!==revision.current)return
        setDashboard(unwrapData<DashboardData | null>(response, null))
      }

      if ((!user?.permissions||user.permissions.includes('settings.view')) && window.api?.getSettings) {
        const response = await window.api.getSettings()
        if(latest!==revision.current)return
        const nextSettings = { ...defaultStoreSettings, ...unwrapData<Record<string, string>>(response, {}) }
        setStoreSettings(nextSettings)
        const nextTax = Number(nextSettings.TaxPercent ?? 0)
        if (Number.isFinite(nextTax)) setTaxPercent(Math.min(100, Math.max(0, nextTax)))
      }
    } catch (error: any) {
      setNotice({ tone: 'error', text: error?.message ?? 'Could not load product data.' })
    } finally {if(latest===revision.current)setLoading(false)}
  }, [user])

  useEffect(() => {
    let mounted = true

    const checkSetup = async () => {
      try {
        if (!window.api?.getSetupStatus) throw new Error('Local service unavailable. Check the SecureStore connection.')
        const response = await window.api.getSetupStatus()
        if (!mounted) return

        setSetupRequired(Boolean(!browser && response?.success && response.data?.setupRequired))
        if(browser && response?.success && response.data?.setupRequired)setLoginMessage('Installation requires administrator provisioning by the local operator.')
        if (response?.success === false && response.message) {
          setLoginMessageTone('error')
          setLoginMessage(response.message)
        }
      } catch (error: any) {
        if (mounted) {
          setLoginMessageTone('error')
          setLoginMessage(error?.message ?? 'Could not check setup status.')
        }
      } finally {
        if (mounted) setSetupChecked(true)
      }
    }

    checkSetup()
    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    if (!user) return
    const refresh=(event:Event)=>{
      const {products,settings,dashboard,branchId}=(event as CustomEvent).detail
      if(branchId!==user.activeScope?.branchId)return
      revision.current++
      setLoading(false)
      if((user.permissions?.includes('reports.view')??user.roleName==='Admin') && dashboard) setDashboard(dashboard)
      setProducts(normalizeProducts({success:true,data:products},[]))
      const updated={...defaultStoreSettings,...settings}
      setStoreSettings(updated)
      setTaxPercent(Number(updated.TaxPercent))
    }
    window.addEventListener('pos:refresh',refresh)
    return ()=>window.removeEventListener('pos:refresh',refresh)
  }, [loadProducts, user])

  useEffect(() => {
    if (user && !accessibleNavItems.some((item) => item.id === activeScreen)) {
      setActiveScreen(accessibleNavItems[0]?.id??'account')
    }
  }, [accessibleNavItems, activeScreen, user])

  useEffect(() => {
    if (user && ['checkout','overview'].includes(activeScreen)) {
      loadProducts()
    }
  }, [activeScreen, loadProducts, user])

  useEffect(()=>{
    dirty.current=false
    screenScrollRef.current?.scrollTo(0,0)
    const shortcut=(e:KeyboardEvent)=>{
      if(user&&activeScreen==='checkout'&&purchaseStep==='closed'&&e.key==='F2'){
        e.preventDefault()
        searchRef.current?.querySelector('input')?.focus()
      }
    }
    window.addEventListener('keydown',shortcut)
    return ()=>window.removeEventListener('keydown',shortcut)
  },[activeScreen,user,purchaseStep])

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!user || isInteractiveElement(document.activeElement)) return

      const target = getKeyboardScrollTarget()
      if (!target) return

      const line = 72
      const page = Math.max(280, Math.floor(target.clientHeight * 0.82))
      let top = 0

      if (event.key === 'ArrowDown') top = line
      if (event.key === 'ArrowUp') top = -line
      if (event.key === 'PageDown' || event.key === ' ') top = page
      if (event.key === 'PageUp') top = -page

      if (event.key === 'Home') {
        event.preventDefault()
        target.scrollTo({ top: 0, behavior: 'auto' })
        return
      }

      if (event.key === 'End') {
        event.preventDefault()
        target.scrollTo({ top: target.scrollHeight, behavior: 'auto' })
        return
      }

      if (top !== 0) {
        event.preventDefault()
        target.scrollBy({ top, behavior: 'auto' })
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [getKeyboardScrollTarget, user])

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setShowSearchResults(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleLogin = async () => {
    if (isSigningIn) return
    setIsSigningIn(true)
    setLoginMessage('')
    setLoginMessageTone('error')

    try {
      if (window.api?.login) {
        const response = await window.api.login({ username, password })
        if (!response.success || !response.user) {
          setLoginMessageTone('error')
          setLoginMessage(response.message || 'Login failed.')
          return
        }

        setPassword('')
        setUser(response.user)
        setActiveScreen('checkout')
        return
      }

      throw new Error('Local service unavailable. Check the SecureStore connection.')
    } catch (error: any) {
      setLoginMessageTone('error')
      setLoginMessage(error?.message ?? 'Unable to sign in.')
    } finally {
      setIsSigningIn(false)
    }
  }

  const handleInitialSetup = async () => {
    setSetupMessage('')
    const request: InitialAdminRequest = {
      username: setupForm.username.trim(),
      fullName: setupForm.fullName.trim(),
      plainPassword: setupForm.plainPassword
    }

    if (setupForm.plainPassword !== setupForm.confirmPassword) {
      setSetupMessage('Passwords do not match.')
      return
    }

    try {
      setIsSettingUp(true)
      const response = await window.api?.createInitialAdmin?.(request)
      if (!response?.success) {
        setSetupMessage(response?.message || 'Could not create the admin account.')
        return
      }

      setSetupRequired(false)
      setUsername(request.username)
      setPassword('')
      setSetupForm((current) => ({ ...current, plainPassword: '', confirmPassword: '' }))
      setLoginMessageTone('success')
      setLoginMessage(response.message || 'Admin account created. Sign in to continue.')
    } catch (error: any) {
      setSetupMessage(error?.message ?? 'Could not create the admin account.')
    } finally {
      setIsSettingUp(false)
    }
  }

  const handleLogout = () => {
    if(!browser){
      onSwitch(null)
      void window.api?.logout?.().catch(()=>{})
      return
    }
    void (async()=>{
      const result=await window.api?.logout?.().catch(()=>undefined)
      if(result?.success)onSwitch(null)
      else setNotice({tone:'error',text:'Unable to sign out. Reconnect to the local server and try again.'})
    })()
  }

  useEffect(() => {
    const expire = () => {if(user)onSwitch(null,true)}
    window.addEventListener('pos:session-expired', expire)
    return () => window.removeEventListener('pos:session-expired', expire)
  }, [user])

  useEffect(() => {
    if (purchaseStep === 'closed') return
    const work=document.querySelectorAll<HTMLElement>('.terminal > :is(main,aside)')
    const previous = document.activeElement as HTMLElement | null
    work.forEach(element=>element.inert=true)
    const modal = document.querySelector<HTMLElement>('[role="dialog"]')
    const focusable = () => Array.from(modal?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select, [tabindex="0"]') ?? [])
    focusable()[0]?.focus()
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saleInFlight.current) setPurchaseStep('closed')
      if (event.key !== 'Tab') return
      const nodes = focusable()
      const first = nodes[0], last = nodes[nodes.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', keydown)
    return () => { document.removeEventListener('keydown', keydown); work.forEach(element=>element.inert=false);previous?.focus() }
  }, [purchaseStep])

  const searchProducts = useCallback(
    async (query: string) => {
      const sequence = ++searchSequence.current
      setSearchQuery(query)
      setNotice(null)

      if (query.trim().length < 2) {
        setSearchResults([])
        setShowSearchResults(false)
        return
      }

      try {
        if (window.api?.searchProducts) {
          const response = await window.api.searchProducts(query)
          if (sequence !== searchSequence.current) return
          setSearchResults(normalizeProducts(response, []))
        } else {
          throw new Error('Product search is unavailable. Restart the app.')
        }

        setShowSearchResults(true)
      } catch (error: any) {
        setNotice({ tone: 'error', text: error?.message ?? 'Product search failed.' })
      }
    },
    []
  )

  const addToCart = useCallback((product: ProductCard) => {
    setCart((existingCart) => {
      const existing = existingCart.find((line) => line.id === product.id)
      const nextQuantity = existing ? existing.quantity + 1 : 1

      if (product.stock < nextQuantity) {
        setNotice({ tone: 'error', text: `${product.name} has only ${product.stock} in stock.` })
        return existingCart
      }

      if (existing) {
        return existingCart.map((line) =>
          line.id === product.id ? { ...line, quantity: nextQuantity } : line
        )
      }

      return [...existingCart, { ...product, quantity: 1 }]
    })

    searchSequence.current++
    setSearchQuery('')
    setSearchResults([])
    setShowSearchResults(false)
  }, [])

  const updateQuantity = (productId: number, delta: number) => {
    setCart((existingCart) =>
      existingCart
        .map((line) => {
          if (line.id !== productId) return line
          const quantity = line.quantity + delta
          if (quantity > line.stock) {
            setNotice({ tone: 'error', text: `${line.name} has only ${line.stock} in stock.` })
            return line
          }
          return { ...line, quantity }
        })
        .filter((line) => line.quantity > 0)
    )
  }

  const setCartQuantity = (productId: number, rawQuantity: string) => {
    const trimmedQuantity = rawQuantity.trim()
    if (!trimmedQuantity) return

    const quantity = Number(trimmedQuantity)
    if (!Number.isInteger(quantity) || quantity < 1) {
      setNotice({ tone: 'error', text: 'Quantity must be a whole number greater than 0.' })
      return
    }

    const cartLine = cart.find((line) => line.id === productId)
    if (!cartLine) return

    const nextQuantity = Math.min(quantity, cartLine.stock)
    if (quantity > cartLine.stock) {
      setNotice({ tone: 'error', text: `${cartLine.name} has only ${cartLine.stock} in stock.` })
    }

    setCart((existingCart) =>
      existingCart.map((line) =>
        line.id === productId ? { ...line, quantity: nextQuantity } : line
      )
    )
  }

  const removeFromCart = (productId: number) => {
    setCart((existingCart) => existingCart.filter((line) => line.id !== productId))
  }

  const startPurchaseFlow = () => {
    if (cart.length === 0) {
      setNotice({ tone: 'error', text: 'Add at least one product before starting a purchase.' })
      return
    }

    if(!hasValidPaidAmount){setNotice({tone:'error',text:'Enter a valid amount received or choose Exact.'});return}

    setNotice(null)
    setPurchaseStep('customer')
  }

  const completeSale = async () => {
    if (!user) {
      setNotice({ tone: 'error', text: 'Please sign in before completing a sale.' })
      return
    }

    if (!canComplete) {
      setNotice({ tone: 'error', text: missingBillItems[0] || 'Enter valid payment and account details before completing the sale.' })
      return
    }

    if (saleInFlight.current) return
    saleInFlight.current = true
    setIsProcessing(true)
    try {
    let cartForSale = cart
    if (window.api?.getProducts) {
      const latestProducts = normalizeProducts(await window.api.getProducts(), [])
      setProducts(latestProducts)
      const availabilityError = validateCartAvailability(cart, latestProducts)
      if (availabilityError) {
        setNotice({ tone: 'error', text: availabilityError })
        return
      }
      if (cart.some(line => latestProducts.find(p => p.id === line.id)?.price !== line.price)) {
        setCart(cart.map(line => ({ ...line, ...latestProducts.find(p => p.id === line.id) })))
        setNotice({ tone: 'error', text: 'Product prices changed. Review the updated bill before completing the sale.' })
        return
      }
      const latestById = new Map(latestProducts.map((product) => [product.id, product]))
      cartForSale = cart.map((line) => {
        const latest = latestById.get(line.id)
        return latest ? { ...line, name: latest.name, brand: latest.brand, category: latest.category, price: latest.price, stock: latest.stock } : line
      })
    }

    const saleSubtotal = subtotal
    const saleDiscountAmount = discountAmount
    const saleTaxAmount = taxAmount
    const saleTotal = total
    const saleChangeDue = Math.max(0, paid - saleTotal)
    const saleAmountDue = roundMoney(Math.max(0, saleTotal - paid))
    const saleIsDebt = saleAmountDue > 0
    const accountNumberForSale = saleIsDebt ? customerAccountNumber.trim() : ''
    const customerNameForSale = saleIsDebt ? customerName.trim() : ''
    const customerFatherNameForSale = saleIsDebt ? customerFatherName.trim() : ''
    const customerPhoneForSale = saleIsDebt ? customerPhone.trim() : ''
    if (saleIsDebt && (!customerName.trim() || !customerFatherName.trim() || !isValidMobileNumber(customerPhone))) {
      setNotice({ tone: 'error', text: 'Account sale requires customer name, father name, and a valid mobile number.' })
      return
    }

    const receiptDraft: ReceiptSnapshot = {
      invoiceNumber: 'Pending',
      customerAccountNumber: accountNumberForSale || undefined,
      customerName: customerNameForSale || 'Walk-in customer',
      customerFatherName: customerFatherNameForSale,
      customerPhone: customerPhoneForSale,
      cashierName: user.fullName,
      createdAt: new Date().toISOString(),
      items: cartForSale.map((line) => ({ ...line })),
      subtotal: saleSubtotal,
      discountAmount: saleDiscountAmount,
      discountPercent,
      taxAmount: saleTaxAmount,
      taxPercent,
      total: saleTotal,
      paid,
      changeDue: saleChangeDue,
      amountDue: saleAmountDue,
      paymentStatus: saleIsDebt ? 'Pending' : 'Completed'
    }

    const payload = JSON.stringify([user.userId,cartForSale,paid,taxPercent,discountPercent,accountNumberForSale,
      customerNameForSale,customerFatherNameForSale,customerPhoneForSale])
    if (intent.current?.payload !== payload) intent.current = {payload,id:crypto.randomUUID()}
    const saleRequest: CompleteSaleRequest = {
      operationId:intent.current.id,
      userId: user.userId,
      customerAccountNumber: accountNumberForSale || undefined,
      customerName: customerNameForSale || undefined,
      customerFatherName: customerFatherNameForSale || undefined,
      customerPhone: customerPhoneForSale || undefined,
      cartItems: cartForSale.map((line) => ({
        productId: line.id,
        productName: line.name,
        unitPrice: line.price,
        quantity: line.quantity,
        lineDiscount: 0,
        availableStock: line.stock,
        lineTotal: line.price * line.quantity
      })),
      discountPercent,
      discountAmount: 0,
      taxPercent,
      paidAmount: paid,
      paymentMethod: 'Cash',
      notes: saleIsDebt ? 'Account sale' : 'Walk-in cash sale'
    }

    setNotice({ tone: 'info', text: 'Saving sale…' })
      if (window.api?.completeSale) {
        const response = (await window.api.completeSale(saleRequest)) as SaleResult
        if (!response.success) throw new Error(response.message)

        intent.current = null
        setLastInvoice(response.invoiceNumber ?? null)
        setReceipt({
          ...receiptDraft,
          paid: response.paidAmount ?? receiptDraft.paid,
          items: response.items?.map((row,index) => ({
            ...cartForSale[index], id: row.productId, name: row.productName, price: row.unitPrice, quantity: row.quantity
          })) ?? receiptDraft.items,
          subtotal: response.subTotal ?? receiptDraft.subtotal,
          discountAmount: response.discountAmount ?? receiptDraft.discountAmount,
          taxAmount: response.taxAmount ?? receiptDraft.taxAmount,
          createdAt: response.createdAt ?? receiptDraft.createdAt,
          invoiceNumber: response.invoiceNumber ?? 'Unknown',
          customerId: response.customerId,
          customerAccountNumber: response.customerAccountNumber ?? receiptDraft.customerAccountNumber,
          total: response.netTotal ?? receiptDraft.total,
          changeDue: response.changeAmount ?? receiptDraft.changeDue,
          amountDue: response.amountDue ?? receiptDraft.amountDue,
          paymentStatus: response.paymentStatus ?? receiptDraft.paymentStatus
        })
        setNotice({
          tone: response.paymentStatus === 'Pending' ? 'info' : 'success',
          text: `${response.message} ${response.invoiceNumber ? `Invoice ${response.invoiceNumber}` : ''}${response.amountDue ? ` · Due ${currency.format(response.amountDue)}` : ''}`.trim()
        })
      } else {
        throw new Error('Desktop connection unavailable. Sale was not saved.')
      }

      setCart([])
      setAmountPaid('')
      setCustomerAccountNumber('')
      setCustomerName('')
      setCustomerFatherName('')
      setCustomerPhone('')
      setDiscountPercent(0)
      setPurchaseStep('receipt')
      await loadProducts()
    } catch (error: any) {
      setNotice({ tone: 'error', text: error?.message ?? 'Check sale status before starting a new bill.' })
    } finally {
      saleInFlight.current = false
      setIsProcessing(false)
    }
  }

  if(!user)return <Access setup={setupRequired}>
    {!setupChecked?<p role="status">Checking installation…</p>:setupRequired?
    <form onSubmit={e=>{e.preventDefault();void handleInitialSetup()}}>
      <Field required label="Username" autoComplete="username" value={setupForm.username} onChange={e=>setSetupForm({...setupForm,username:e.target.value})}/>
      <Field required label="Full name" autoComplete="name" value={setupForm.fullName} onChange={e=>setSetupForm({...setupForm,fullName:e.target.value})}/>
      <Field required label="Password" type="password" autoComplete="new-password" value={setupForm.plainPassword} onChange={e=>setSetupForm({...setupForm,plainPassword:e.target.value})}/>
      <small className="hint">At least 12 characters, up to 72 UTF-8 bytes.</small>
      <Field required label="Confirm password" type="password" autoComplete="new-password" value={setupForm.confirmPassword} onChange={e=>setSetupForm({...setupForm,confirmPassword:e.target.value})}/>
      {setupMessage&&<p role="alert">{setupMessage}</p>}
      <Button type="submit" disabled={isSettingUp}>{isSettingUp?'Creating…':'Create admin'}<ArrowRight/></Button>
    </form>:
    <form onSubmit={e=>{e.preventDefault();void handleLogin()}}>
      <Field required label="Username" autoComplete="username" value={username} onChange={e=>setUsername(e.target.value)}/>
      <Field required label="Password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/>
      {loginMessage&&<p role={loginMessageTone==='error'?'alert':'status'}>{loginMessage}</p>}
      <Button type="submit" disabled={isSigningIn}>{isSigningIn?'Signing in…':'Sign in'}<ArrowRight/></Button>
    </form>}
  </Access>

  return (
    <div className="terminal">
      <Shell browser={browser} user={{...user,scopes:choices??user.scopes}} nav={accessibleNavItems} active={activeScreen} clock={clock} scroll={scrollActiveScreen}
        onSelect={id=>{if(activeScreen!==id)guard('Discard edits?',()=>{setNotice(null);setActiveScreen(id)})}}
        onSwitch={id=>guard('Switch branch?',()=>void switchBranch(id),true)}
        onLogout={()=>guard('Sign out?',handleLogout,true)} locked={isProcessing||switching}>
        {pending&&<Confirm title={pending.title} action="Discard and continue" cancel={()=>promptAction(null)}
          confirm={()=>{promptAction(null);pending.run()}}>{pending.message}</Confirm>}
        {switching?<div className="skeleton" role="status">Opening branch…</div>:<>
        {purchaseStep==='closed'&&<NoticeBar notice={notice} onClose={()=>setNotice(null)}/>}
        <div
          onChangeCapture={e=>{if(activeScreen!=='checkout'&&e.target instanceof HTMLElement&&e.target.closest('form,[data-edit]')&&!e.target.matches('[type=search],[placeholder^=Search],[aria-label="Stock product"],.gridview input'))dirty.current=true}}
          ref={screenScrollRef}
          data-scroll-region="screen"
          tabIndex={0}
          className="min-h-0 flex-1 overflow-y-auto outline-none"
        >
        {visible('overview')&&activeScreen==='overview'&&<Overview data={dashboard} loading={loading}/>}
        {['business','devices','audit','access'].includes(activeScreen)&&visible(activeScreen)&&<Administration key={activeScreen} page={activeScreen} user={user} changed={async()=>{dirty.current=false;const response=await window.api?.workspace('SCOPES');if(response?.success)choose(response.data as User['scopes'])}}/>}
        {activeScreen === 'account' && <AccountScreen user={user} />}
        {visible('service')&&activeScreen==='service'&&<ServiceFloor scope={user.activeScope} grants={user.permissions??[]}/>}
        {visible('floorplan')&&activeScreen==='floorplan'&&<FloorPlan scope={user.activeScope} grants={user.permissions??[]}/>}
        {visible('reservations')&&activeScreen==='reservations'&&<Reservations scope={user.activeScope} grants={user.permissions??[]}/>}
        {visible('guestbooking')&&activeScreen==='guestbooking'&&<GuestBooking zone={user.activeScope?.zone}/>}
        {visible('kitchen')&&activeScreen==='kitchen'&&<KitchenDisplay scope={user.activeScope}/>}
        {visible('menu')&&activeScreen==='menu'&&<MenuManager scope={user.activeScope} grants={user.permissions??[]}/>}
        {visible('ingredients')&&activeScreen==='ingredients'&&<IngredientStock scope={user.activeScope} grants={user.permissions??[]}/>}
        {visible('restaurant')&&activeScreen==='restaurant'&&<RestaurantSetup scope={user.activeScope} grants={user.permissions??[]}/>}
        {visible('products') && activeScreen === 'products' && <ProductsScreen createAllowed={allowed('products.create')} categoriesAllowed={!!user.activeScope&&allowed('catalogue.manage')} userId={user.userId} />}
        {visible('stock') && activeScreen === 'stock' && <StockScreen adjustAllowed={allowed('stock.adjust')} editAllowed={allowed('products.edit')} snapshots={allowed('backup.manage')} userId={user.userId} />}
        {visible('debts') && activeScreen === 'debts' && <DebtsScreen repay={allowed('accounts.repay')} />}
        {visible('reports') && activeScreen === 'reports' && <ReportsScreen invoices={allowed('sales.view')} exportAllowed={allowed('reports.export')} />}
        {visible('backups') && activeScreen === 'backups' && <BackupScreen exportAllowed={allowed('reports.export')} userId={user.userId} scoped={!!user.activeScope} />}
        {visible('users') && activeScreen === 'users' && <UsersScreen userId={user.userId} />}
        {visible('settings') && activeScreen === 'settings' && <SettingsScreen scoped={!!user.activeScope} backupAllowed={allowed('backup.manage')} userId={user.userId} />}

        {visible('checkout') && activeScreen === 'checkout' && (
        <section ref={checkoutScrollRef} data-scroll-region="checkout" className="checkout">
        <div className="till">
          <div className="flex min-w-0 flex-col gap-4">
            <div className="no-print flex gap-3">
              <div ref={searchRef} className="finder relative flex-1">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                <input
                  className="h-14 w-full rounded-xl border-2 border-white bg-white pl-12 pr-4 text-base font-medium shadow-sm outline-none transition focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                  aria-label="Search products" placeholder="Search products or scan barcode"
                  onKeyDown={e=>{
                    if(e.key==='Escape')setShowSearchResults(false)
                    if(e.key==='Enter'&&searchQuery.trim()){
                      e.preventDefault()
                      const value=searchQuery.trim()
                      const seq=++searchSequence.current
                      void window.api?.searchProducts?.(value).then(result=>{
                        if(seq!==searchSequence.current)return
                        const found=normalizeProducts(result)
                        if(found.length===1)addToCart(found[0])
                        else {setSearchResults(found);setShowSearchResults(true)}
                      }).catch(()=>setNotice({tone:'error',text:'Search unavailable.'}))
                    }
                  }}
                  value={searchQuery}
                  onChange={(event) => searchProducts(event.target.value)}
                />

                <kbd>F2</kbd>
                {showSearchResults && (
                  <div className="absolute left-0 right-0 top-full z-40 mt-2 max-h-80 overflow-auto rounded-xl border border-slate-200 bg-white shadow-sm">
                    {searchResults.length === 0 ? (
                      <div className="p-4 text-sm font-medium text-slate-500">No matching products found.</div>
                    ) : (
                      searchResults.map((product) => (
                        <button
                          key={product.id}
                          className="flex w-full items-center gap-4 border-b border-slate-100 p-4 text-left transition last:border-0 hover:bg-indigo-50"
                          onClick={() => addToCart(product)}
                        >
                          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-50 text-indigo-600">
                            <Package className="h-6 w-6" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-bold">{product.name}</span>
                            <span className="block truncate text-sm text-slate-500">
                              {product.brand || product.category} · {product.category}
                            </span>
                          </span>
                          <span className="text-right">
                            <span className="block text-lg font-semibold text-indigo-600">{currency.format(product.price)}</span>
                            <span className="block text-xs font-semibold text-slate-500">{product.stock} in stock</span>
                          </span>
                          <ChevronRight className="h-5 w-5 text-slate-400" />
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

            </div>

            <Catalogue products={products} loading={loading} add={addToCart} manage={visible('products')?()=>setActiveScreen('products'):undefined}/>
          </div>
          <aside className="ticket">
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-white bg-white shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 p-5">
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <ShoppingCart className="h-5 w-5 text-indigo-600" />
                  Current sale
                </h2>
                <span className="rounded-full bg-indigo-600 px-3 py-1 text-sm font-semibold text-white">
                  {cartCount} items
                </span>
              </div>

              <div className="min-h-0 flex-1 overflow-auto">
                {cart.length === 0 ? (
                  <div className="flex h-full min-h-32 flex-col items-center justify-center p-8 text-center text-slate-400">
                    <ShoppingCart className="mb-4 h-12 w-12 opacity-40" />
                    <p className="font-bold">Cart is empty</p>
                    <p className="mt-1 text-sm">Search or select a product to start a sale.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {cart.map((item) => (
                      <div key={item.id} className="grid grid-cols-[1fr_auto] gap-3 p-4">
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{item.name}</p>
                          <p className="text-sm font-semibold text-slate-500">{currency.format(item.price)} each</p>
                          <div className="mt-3 flex items-center gap-2">
                            <button
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 hover:bg-slate-50"
                              onClick={() => updateQuantity(item.id, -1)}
                              aria-label={`Decrease ${item.name} quantity`}
                            >
                              <Minus className="h-4 w-4" />
                            </button>
                            <input
                              aria-label={`Quantity for ${item.name}`}
                              className="h-8 w-16 rounded-lg border border-slate-200 bg-slate-50 px-2 text-center font-semibold text-slate-950 outline-none transition focus:border-indigo-400 focus:bg-white focus:ring-2 focus:ring-indigo-100"
                              type="number"
                              min="1"
                              max={item.stock}
                              step="1"
                              inputMode="numeric"
                              value={item.quantity}
                              onFocus={(event) => event.currentTarget.select()}
                              onChange={(event) => setCartQuantity(item.id, event.target.value)}
                            />
                            <button
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                              onClick={() => updateQuantity(item.id, 1)}
                              disabled={item.quantity >= item.stock}
                              aria-label={`Increase ${item.name} quantity`}
                            >
                              <Plus className="h-4 w-4" />
                            </button>
                            <button
                              className="ml-1 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              onClick={() => removeFromCart(item.id)}
                              aria-label={`Remove ${item.name} from cart`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                        <p className="text-right text-lg font-semibold text-indigo-600">
                          {currency.format(item.price * item.quantity)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="settle">
              <div className="row">Subtotal <b>{currency.format(subtotal)}</b></div>
              <div className="row"><label>Discount <input type="number" min="0" max="100" step="0.01" aria-label="Discount percent" value={discountPercent||''} placeholder="0" onChange={e=>setDiscountPercent(Math.min(100,Math.max(0,Number(e.target.value))))}/> %</label><b>− {currency.format(discountAmount)}</b></div>
              <div className="row">Tax · {taxPercent}% <b>{currency.format(taxAmount)}</b></div>
              <div className="row due">Total <strong>{currency.format(total)}</strong></div>
              {cart.length>0&&<>
                <div className="cash"><input aria-label="Amount received" placeholder="Amount received" type="number" min="0" step=".01" value={amountPaid} onChange={e=>setAmountPaid(e.target.value)}/>
                <Button variant="quiet" onClick={()=>setAmountPaid(total.toFixed(2))}>Exact</Button></div>
                <div className="row" role="status">{isDebtSale?'Outstanding':'Change due'}<b>{currency.format(isDebtSale?amountDue:changeDue)}</b></div>
              </>}
              <div className="cash">
                <Button disabled={!cart.length||isProcessing} onClick={()=>{
                  if(!hasValidPaidAmount||isDebtSale)startPurchaseFlow()
                  else {setNotice(null);setPurchaseStep('bill')}
                }}>Review Bill <ArrowRight/></Button>
                <Button variant="quiet" disabled={!receipt} onClick={printReceipt} title="Print last receipt"><Printer/> Receipt</Button>
              </div>
              <span className="hint">{lastInvoice?'Last invoice · '+lastInvoice:'Cash payments only'}</span>
            </div>
          </aside>
        </div>
        </section>
        )}
        </div>
        </>}
      </Shell>

      {receipt && <div className="print-receipt"><BillView {...receipt} storeSettings={storeSettings} title="Sale receipt" /></div>}

      {purchaseStep !== 'closed' && (
        <div role="dialog" aria-modal="true" aria-label="Purchase" className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-6 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-hidden rounded-xl bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-100 p-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-indigo-500">
                  {purchaseStep === 'customer' && 'Step 1 of 3'}
                  {purchaseStep === 'bill' && 'Step 2 of 3'}
                  {purchaseStep === 'receipt' && 'Receipt ready'}
                </p>
                <h2 className="mt-1 text-2xl font-semibold">
                  {purchaseStep === 'customer' && 'Customer details'}
                  {purchaseStep === 'bill' && 'Bill preview'}
                  {purchaseStep === 'receipt' && 'Purchase receipt'}
                </h2>
              </div>
              <button
                disabled={isProcessing} onClick={() => setPurchaseStep('closed')}
                className="rounded-xl border border-slate-200 px-3 py-2 font-semibold text-slate-600 hover:bg-slate-50"
              >
                Close
              </button>
            </div>

            <div data-scroll-region="modal" tabIndex={0} className="max-h-[calc(92vh-96px)] overflow-auto p-5 outline-none">
              {notice?.tone==='error'&&<NoticeBar notice={notice} onClose={()=>setNotice(null)}/>}
              {purchaseStep === 'customer' && (
                <div className="grid gap-4">
                  <div className="rounded-xl bg-slate-50 p-4">
                    <p className="text-sm font-bold text-slate-500">Cart total</p>
                    <p className="text-3xl font-semibold text-indigo-600">{currency.format(total)}</p>
                    <p className="mt-1 text-sm font-semibold text-slate-500">{cartCount} item(s) will be purchased.</p>
                  </div>
                  <div className="grid gap-2 text-sm font-bold text-slate-600">
                    Payment method
                    <div className="flex h-11 items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-sm font-semibold text-emerald-800">
                      <span>Cash only</span>
                      <span>Recorded in payment history</span>
                    </div>
                  </div>
                  <div className="grid gap-2 text-sm font-bold text-slate-600">
                    Amount received
                    <div className="grid grid-cols-[1fr_auto] gap-2">
                      <input
                        className="h-12 rounded-xl border border-slate-200 px-4 text-xl font-semibold text-slate-950 outline-none focus:border-emerald-400"
                        type="number"
                        min="0"
                        step="0.01"
                        value={amountPaid}
                        onChange={(event) => setAmountPaid(event.target.value)}
                        aria-label="Amount received" placeholder="0.00"
                      />
                      <button
                        onClick={() => setAmountPaid(total.toFixed(2))}
                        className="h-12 rounded-xl bg-emerald-100 px-4 font-semibold text-emerald-700"
                      >
                        Exact
                      </button>
                    </div>
                  </div>
                  <div className={`flex items-center justify-between rounded-xl border p-4 ${isDebtSale ? 'border-amber-100 bg-amber-50' : 'border-emerald-100 bg-emerald-50'}`}>
                    <span className={`font-semibold ${isDebtSale ? 'text-amber-700' : 'text-emerald-700'}`}>{isDebtSale ? 'To be paid' : 'Change due'}</span>
                    <span className={`text-2xl font-semibold ${isDebtSale ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {currency.format(isDebtSale ? amountDue : changeDue)}
                    </span>
                  </div>
                  {isDebtSale && (
                    <div className="grid gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                      <p className="text-sm font-semibold text-amber-900">Customer account details</p>
                      <input
                        className="h-11 rounded-xl border border-amber-200 bg-white px-4 text-base font-semibold uppercase text-slate-950 outline-none focus:border-indigo-400"
                        value={customerAccountNumber}
                        onChange={(event) => setCustomerAccountNumber(event.target.value.toUpperCase())}
                        aria-label="Existing Account ID optional" placeholder="Existing Account ID optional"
                      />
                      <input
                        className="h-11 rounded-xl border border-amber-200 bg-white px-4 text-base font-semibold text-slate-950 outline-none focus:border-indigo-400"
                        value={customerName}
                        onChange={(event) => setCustomerName(event.target.value)}
                        aria-label="Customer name" placeholder="Customer name"
                      />
                      <input
                        className="h-11 rounded-xl border border-amber-200 bg-white px-4 text-base font-semibold text-slate-950 outline-none focus:border-indigo-400"
                        value={customerFatherName}
                        onChange={(event) => setCustomerFatherName(event.target.value)}
                        aria-label="Father name" placeholder="Father name"
                      />
                      <input
                        className="h-11 rounded-xl border border-amber-200 bg-white px-4 text-base font-semibold text-slate-950 outline-none focus:border-indigo-400"
                        value={customerPhone}
                        onChange={(event) => setCustomerPhone(event.target.value)}
                        aria-label="Mobile number" placeholder="Mobile number"
                      />
                    </div>
                  )}
                  <button
                    onClick={() => {
                      if (!hasValidPaidAmount) {
                        setNotice({ tone: 'error', text: 'Enter a valid amount received.' })
                        return
                      }
                      if (missingBillItems.length > 0) {
                        setNotice({ tone: 'error', text: missingBillItems[0] })
                        return
                      }
                      setNotice(null)
                      setPurchaseStep('bill')
                    }}
                    className="h-12 rounded-xl bg-indigo-600 font-semibold text-white"
                  >
                    Review Bill
                  </button>
                </div>
              )}

              {purchaseStep === 'bill' && (
                <div className="grid gap-4">
                  <BillView
                    storeSettings={storeSettings}
                    title="Bill Preview"
                    invoiceNumber="Not created yet"
                    customerId={undefined}
                    customerAccountNumber={isDebtSale ? customerAccountNumber.trim() || undefined : undefined}
                    customerName={isDebtSale ? customerName : ''}
                    customerFatherName={isDebtSale ? customerFatherName : ''}
                    customerPhone={isDebtSale ? customerPhone : ''}
                    cashierName={user.fullName}
                    items={cart}
                    subtotal={subtotal}
                    discountAmount={discountAmount}
                    discountPercent={discountPercent}
                    taxAmount={taxAmount}
                    taxPercent={taxPercent}
                    total={total}
                    paid={paid}
                    changeDue={changeDue}
                    amountDue={amountDue}
                    paymentStatus={isDebtSale ? 'Pending' : 'Completed'}
                  />
                  <div className="decision grid grid-cols-2 gap-3">
                    <button
                      onClick={() => setPurchaseStep('customer')}
                      className="h-12 rounded-xl border border-slate-200 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Back
                    </button>
                    <button
                      onClick={completeSale}
                      disabled={!canComplete}
                      className="flex h-12 items-center justify-center gap-2 rounded-xl bg-indigo-600 font-semibold text-white disabled:opacity-40"
                    >
                      {isProcessing && <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" />}
                      {isProcessing ? 'Saving...' : isDebtSale ? 'Save Debt Sale' : 'Complete Purchase'}
                    </button>
                  </div>
                </div>
              )}

              {purchaseStep === 'receipt' && receipt && (
                <div className="grid gap-4">
                  <BillView
                    storeSettings={storeSettings}
                    title="Receipt"
                    createdAt={receipt.createdAt}
                    invoiceNumber={receipt.invoiceNumber}
                    customerId={receipt.customerId}
                    customerAccountNumber={receipt.customerAccountNumber}
                    customerName={receipt.customerName}
                    customerFatherName={receipt.customerFatherName}
                    customerPhone={receipt.customerPhone}
                    cashierName={receipt.cashierName}
                    items={receipt.items}
                    subtotal={receipt.subtotal}
                    discountAmount={receipt.discountAmount}
                    discountPercent={receipt.discountPercent}
                    taxAmount={receipt.taxAmount}
                    taxPercent={receipt.taxPercent}
                    total={receipt.total}
                    paid={receipt.paid}
                    changeDue={receipt.changeDue}
                    amountDue={receipt.amountDue}
                    paymentStatus={receipt.paymentStatus}
                  />
                  <div className="decision grid grid-cols-2 gap-3">
                    <button
                      disabled={isProcessing} onClick={() => setPurchaseStep('closed')}
                      className="h-12 rounded-xl border border-slate-200 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Done
                    </button>
                    <button
                      onClick={printReceipt}
                      className="flex h-12 items-center justify-center gap-2 rounded-xl bg-slate-950 font-semibold text-white"
                    >
                      <Printer className="h-5 w-5" />
                      Print Receipt
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
