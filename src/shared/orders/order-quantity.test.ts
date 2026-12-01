import { describe, expect, it } from 'vitest'
import { parseQuantityInput, stepQuantity } from './order-quantity'

describe('كمية الطلب بمنازل عشرية', () => {
  it.each([
    ['3.2', 3.2], ['3,25', 3.25], ['3٫5', 3.5], ['٣٫٢', 3.2], ['12', 12], [' 0.5 ', 0.5], ['.75', 0.75], ['4.', 4], ['2.345', 2.35],
  ])('يقرأ «%s» كـ %s', (text, value) => expect(parseQuantityInput(text)).toBe(value))

  it.each(['', '0', '0.00', '-2', 'abc', '3.2.1', '1e3'])('يرفض «%s»', (text) => expect(parseQuantityInput(text)).toBeNull())

  it('الزر يغيّر الآحاد ويحافظ على الكسر بدون أخطاء الفاصلة العائمة', () => {
    expect(stepQuantity(3.2, 1)).toBe(4.2)
    expect(stepQuantity(3.2, -1)).toBe(2.2)
    expect(stepQuantity(1.5, -1)).toBe(0.5)
    expect(stepQuantity(0.1, 1)).toBe(1.1)
    expect(stepQuantity(1, -1)).toBeNull()
    expect(stepQuantity(0.5, -1)).toBeNull()
  })
})
