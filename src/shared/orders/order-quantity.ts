import Decimal from 'decimal.js'

/** أقصى عدد منازل عشرية للكمية (مثل 3.25 متر). */
export const QUANTITY_DECIMALS = 2

const ARABIC_DIGITS = /[٠-٩۰-۹]/g
const toLatinDigit = (digit: string) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit) >= 0 ? '٠١٢٣٤٥٦٧٨٩'.indexOf(digit) : '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))

/**
 * يقرأ الكمية المكتوبة: يقبل الفاصلة أو النقطة أو الفاصلة العربية، والأرقام العربية،
 * ويقرّب إلى منزلتين عشريتين. يرجع null إذا لم تكن رقمًا أكبر من صفر.
 */
export function parseQuantityInput(text: string): number | null {
  const normalized = text.trim().replace(ARABIC_DIGITS, toLatinDigit).replace(/[٫,،]/g, '.').replace(/\s+/g, '')
  if (!/^\d*\.?\d+$|^\d+\.$/.test(normalized)) return null
  const value = new Decimal(normalized).toDecimalPlaces(QUANTITY_DECIMALS, Decimal.ROUND_HALF_UP)
  return value.greaterThan(0) ? value.toNumber() : null
}

/** أزرار + و −: تغيّر منزلة الآحاد وتحافظ على الكسر (3.2 ← 4.2 أو 2.2). ترجع null إن أصبحت الكمية صفرًا أو أقل. */
export function stepQuantity(current: number, direction: 1 | -1): number | null {
  const next = new Decimal(current).plus(direction).toDecimalPlaces(QUANTITY_DECIMALS)
  return next.greaterThan(0) ? next.toNumber() : null
}
