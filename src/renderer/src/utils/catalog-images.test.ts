import { describe, expect, it } from 'vitest'
import { categoryImage, normalizeCatalogName, productImage } from './catalog-images'

const slug = (url: string | null) => url?.split('/').pop()?.replace(/\.webp.*$/, '') ?? null

describe('صور الكتالوج من موقع المطبعة', () => {
  it('يوحّد الحروف الفارسية والمقاسات قبل المقارنة', () => {
    expect(normalizeCatalogName('ماج سبلیمیشن اید ذھبي')).toBe(normalizeCatalogName('ماج سبليميشن إيد ذهبي'))
    expect(normalizeCatalogName('كيس 10×25×35')).toBe(normalizeCatalogName('كيس 10*25*35'))
  })

  it('يربط أسماء التطبيق بصورة المنتج الصحيحة', () => {
    expect(slug(productImage('ماج سبلیمیشن اید ذھبي'))).toBe('mug-gold-handle')
    expect(slug(productImage('برواز شھادة A3 اسود'))).toBe('certificate-frame-a3-black')
    expect(slug(productImage('برواز شھادة A4 اسود وسلفر'))).toBe('certificate-frame-a4-black-silver')
    expect(slug(productImage('كيس 15*35*45'))).toBe('bag-15x35x45')
    expect(slug(productImage('فریم صورمع ساعة'))).toBe('photo-frame-clock')
  })

  it('لا يخلط الكلمات المتشابهة ويستخدم كلمات مفتاحية للخدمات', () => {
    expect(slug(productImage('كاسات كرتون دبل 8 اوز'))).toBe('paper-cups')
    expect(slug(productImage('كروت عمل وجه واحد'))).toBe('service-business-cards')
    expect(slug(categoryImage('شوادر ولافتات اعلانية'))).toBe('roll-up')
    expect(productImage('xyz')).toBeNull()
  })
})

describe('ترتيب الكلمات المفتاحية', () => {
  it('الدوسية تسبق النايلون والكلاسر بإملاءين', () => {
    expect(slug(productImage('دوسية نايلون'))).toBe('binder-black')
    expect(slug(productImage('كيس نايلون'))).toBe('nylon-bags')
    expect(slug(productImage('كلاسر أسود'))).toBe('binder-black')
  })
})
