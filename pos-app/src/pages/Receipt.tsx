import type { PaymentStatus } from '../../shared/types'
import type { CartLine, StoreSettings } from './POSPage'

export const currency = new Intl.NumberFormat('en-PK', {
  style: 'currency',
  currency: 'PKR', minimumFractionDigits: 2, maximumFractionDigits: 2
})

export function BillView({
  storeSettings,
  createdAt,
  title,
  invoiceNumber,
  customerId,
  customerAccountNumber,
  customerName,
  customerFatherName,
  customerPhone,
  cashierName,
  items,
  subtotal,
  discountAmount,
  discountPercent,
  taxAmount,
  taxPercent,
  total,
  paid,
  changeDue,
  amountDue,
  paymentStatus
}: {
  storeSettings: StoreSettings
  createdAt?: string
  title: string
  invoiceNumber: string
  customerId?: number
  customerAccountNumber?: string
  customerName: string
  customerFatherName: string
  customerPhone: string
  cashierName: string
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
}) {
  const hasDebt = paymentStatus === 'Pending' && amountDue > 0

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex items-start justify-between border-b border-slate-100 pb-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-indigo-500">{storeSettings.ShopName}</p>
          <h3 className="mt-1 text-2xl font-semibold">{title}</h3>
          {storeSettings.ReceiptHeaderMessage && (
            <p className="mt-1 text-sm font-semibold text-slate-600">{storeSettings.ReceiptHeaderMessage}</p>
          )}
          <p className="mt-1 text-sm font-semibold text-slate-500">Invoice: {invoiceNumber}</p>
          {storeSettings.ReceiptShowAddress !== 'false' && storeSettings.ShopAddress && (
            <p className="mt-1 max-w-sm text-sm font-semibold text-slate-500">{storeSettings.ShopAddress}</p>
          )}
          {storeSettings.ReceiptShowPhone !== 'false' && storeSettings.ShopPhone && (
            <p className="text-sm font-semibold text-slate-500">Phone: {storeSettings.ShopPhone}</p>
          )}
          {storeSettings.ShopEmail && <p className="text-sm font-semibold text-slate-500">{storeSettings.ShopEmail}</p>}
        </div>
        <div className="text-right text-sm font-semibold text-slate-500">
          <p>{new Date(createdAt || Date.now()).toLocaleString()}</p>
          <p>Cashier: {cashierName}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 py-4 text-sm">
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="font-bold text-slate-500">Customer</p>
          <p className="font-semibold text-slate-950">{customerName}</p>
          {customerAccountNumber && <p className="font-semibold text-indigo-600">Account {customerAccountNumber}</p>}
          {customerId && <p className="font-semibold text-indigo-600">ID #{customerId}</p>}
          {customerFatherName && <p className="font-semibold text-slate-500">Father: {customerFatherName}</p>}
          {customerPhone && <p className="font-semibold text-slate-500">{customerPhone}</p>}
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="font-bold text-slate-500">Payment</p>
          <p className="font-semibold text-slate-950">{hasDebt ? 'Debt sale' : 'Cash purchase'}</p>
          <p className="font-semibold text-slate-500">Paid {currency.format(paid)}</p>
          {hasDebt && <p className="font-semibold text-amber-700">To be paid {currency.format(amountDue)}</p>}
        </div>
      </div>

      <table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-3 py-2">Product</th>
            <th className="px-3 py-2 text-right">Qty</th>
            <th className="px-3 py-2 text-right">Price</th>
            <th className="px-3 py-2 text-right">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.map((item) => (
            <tr key={item.id}>
              <td className="px-3 py-3 font-bold">{item.name}</td>
              <td className="px-3 py-3 text-right font-semibold">{item.quantity}</td>
              <td className="px-3 py-3 text-right font-semibold">{currency.format(item.price)}</td>
              <td className="px-3 py-3 text-right font-semibold">{currency.format(item.price * item.quantity)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="ml-auto mt-4 grid max-w-sm gap-2 text-sm">
        <div className="flex justify-between"><span className="font-semibold text-slate-500">Subtotal</span><span className="font-semibold">{currency.format(subtotal)}</span></div>
        <div className="flex justify-between"><span className="font-semibold text-slate-500">Discount ({discountPercent}%)</span><span className="font-semibold text-emerald-700">-{currency.format(discountAmount)}</span></div>
        <div className="flex justify-between"><span className="font-semibold text-slate-500">Tax ({taxPercent}%)</span><span className="font-semibold">{currency.format(taxAmount)}</span></div>
        <div className="h-px bg-slate-100" />
        <div className="flex justify-between text-lg"><span className="font-semibold">Total</span><span className="font-semibold text-indigo-600">{currency.format(total)}</span></div>
        <div className="flex justify-between"><span className="font-semibold text-slate-500">Paid</span><span className="font-semibold">{currency.format(paid)}</span></div>
        {hasDebt ? (
          <div className="flex justify-between"><span className="font-semibold text-slate-500">To be paid</span><span className="font-semibold text-amber-700">{currency.format(amountDue)}</span></div>
        ) : (
          <div className="flex justify-between"><span className="font-semibold text-slate-500">Change</span><span className="font-semibold text-emerald-700">{currency.format(changeDue)}</span></div>
        )}
      </div>
      {storeSettings.ReceiptFooterMessage && (
        <p className="mt-5 rounded-xl bg-slate-50 p-3 text-center text-sm font-bold text-slate-600">
          {storeSettings.ReceiptFooterMessage}
        </p>
      )}
    </div>
  )
}
