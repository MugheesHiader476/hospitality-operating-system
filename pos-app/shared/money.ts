// POS numeric(12,2). Reject fractional cents, non-finite values and implicit coercion.
export const maxCents = 999_999_999_999
export function cents(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > maxCents / 100)
    throw new RangeError('Invalid monetary value')
  const result = Math.round(value * 100)
  if (result / 100 !== value) throw new RangeError('Fractional minor unit')
  return result
}

export function rate(value: number): number {
  const bp = cents(value)
  if (bp > 10000) throw new RangeError('Percentage out of range')
  return bp
}

export function percent(amount: number, basisPoints: number) {
  return Number((BigInt(amount) * BigInt(basisPoints) + 5000n) / 10000n)
}

export function totals(gross: number, discountBp: number, taxBp: number, fixed = 0, lines = 0) {
  if (!Number.isSafeInteger(gross) || gross < 0 || gross > maxCents) throw new RangeError('Subtotal out of range')
  const discount = lines + (fixed || percent(gross, discountBp))
  if (discount > gross) throw new RangeError('Excess discount')
  const tax = percent(gross - discount, taxBp)
  const net = gross - discount + tax
  if (net > maxCents) throw new RangeError('Total out of range')
  return {discount, tax, net}
}
