import { WEB_CATALOG_IMAGES } from './catalog-images.data'

/**
 * يربط المنتجات والفئات بصور موقع المطبعة حسب الاسم، دون أي تغيير في قاعدة البيانات.
 * أسماء التطبيق تستخدم أحيانًا حروفًا فارسية (ی، ھ) فتُوحَّد الحروف قبل المقارنة.
 */

export function normalizeCatalogName(value: string): string {
  return value.normalize('NFKC').toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[ىیي]/g, 'ي').replace(/[ھہه]/g, 'ه').replace(/[کك]/g, 'ك').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/سبل[ي]*م[ي]*شن/g, 'سبليميشن')
    .replace(/(\d)\s*[×x*]\s*(?=\d)/g, '$1*')
    .replace(/[()\-–—_,.،:/\\]+/g, ' ')
    .replace(/\s+/g, ' ').trim()
}

const tokens = (value: string) => normalizeCatalogName(value).split(' ').filter(Boolean)
const hasDigit = (token: string) => /\d/.test(token)

/** كلمات تربط الخدمات والفئات التي لا يوجد لها اسم مطابق في الموقع بصورة مناسبة. */
const word = (words: string) => new RegExp(`(^| )(${words})( |$)`)
/** الترتيب مهم: القاعدة الأولى المطابقة هي المعتمدة. */
const KEYWORD_RULES: Array<[RegExp, string]> = [
  [/كاسات كرتون|اكواب كرتون/, 'paper-cups'],
  [word('كروت|كرت|بطاقات|بطاقه'), 'service-business-cards'],
  [/رول اب|roll/, 'roll-up'],
  [word('شوادر|شادر|لافتات|لافته|اعلانيه|اعلانات|احرف'), 'roll-up'],
  [/دوسي|كلاسي?ر|تجليد/, 'binder-black'],
  [/نايلون/, 'nylon-bags'],
  [/ستيكر|ملصقات|ليبل/, 'service-stickers'],
  [/اعراس|مكاتيب|مكتوب|مغلفات/, 'service-wedding'],
  [/ضريبه|فواتير|فاتوره/, 'service-invoice-books'],
  [/حجر.*داير/, 'photo-stone-round'],
  [word('حجر'), 'photo-stone-square'],
  [word('دروع|درع'), 'shield-florida-honey'],
  [/براويز|برواز/, 'certificate-frame-a4-gold-ornate'],
  [/شهادات|شهاده/, 'service-certificates'],
  [/اطارات|فريم/, 'frame-a4-metal'],
  [/كاسات|ماج|كاسه/, 'mug-gold-handle'],
  [/تيرموس/, 'thermos-sublimation'],
  [/مطرات|مطره/, 'bottle-600ml'],
  [/اكياس|كيس|حقيبه/, 'tote-cotton-beige'],
  [/اقمشه|قماش|وشاح|علم/, 'sash-white-fringe'],
  [/هدايا|صور/, 'bamboo-frame-heart'],
  [/ستاند|اكريلك/, 'acrylic-stand-a4'],
  [/طباعه|ورق|خرومو|بروستول|دفاتر|دفتر|وظائف/, 'service-documents'],
]

const imageUrls: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob('../assets/catalog/*.webp', { eager: true, import: 'default' }) as Record<string, string>)
    .map(([path, url]) => [path.split('/').pop()!.replace(/\.webp$/, ''), url])
)

const indexed = WEB_CATALOG_IMAGES.filter((entry) => imageUrls[entry.slug]).map((entry) => ({
  slug: entry.slug,
  exact: new Set(entry.names.map(normalizeCatalogName)),
  compact: new Set(entry.names.map((name) => normalizeCatalogName(name).replace(/ /g, ''))),
  tokens: entry.names.map((name) => new Set(tokens(name))),
}))

function bestMatch(name: string): string | null {
  const normalized = normalizeCatalogName(name)
  if (!normalized) return null
  const own = new Set(tokens(name))
  let best: { slug: string; score: number } | null = null
  for (const entry of indexed) {
    if (entry.exact.has(normalized) || entry.compact.has(normalized.replace(/ /g, ''))) return entry.slug
    for (const candidate of entry.tokens) {
      // المقاسات والأرقام يجب أن تتطابق تمامًا (A4 ≠ A3، 600 ≠ 300).
      const ownNumbers = [...own].filter(hasDigit), candidateNumbers = [...candidate].filter(hasDigit)
      if (ownNumbers.length !== candidateNumbers.length || ownNumbers.some((token) => !candidate.has(token))) continue
      const shared = [...own].filter((token) => candidate.has(token)).length
      const score = shared / Math.max(own.size, candidate.size)
      if (score >= 0.6 && (!best || score > best.score)) best = { slug: entry.slug, score }
    }
  }
  return best?.slug ?? null
}

function keywordMatch(name: string): string | null {
  const normalized = normalizeCatalogName(name)
  for (const [pattern, slug] of KEYWORD_RULES) if (pattern.test(normalized) && imageUrls[slug]) return slug
  return null
}

const cache = new Map<string, string | null>()
function cached(key: string, resolve: () => string | null): string | null {
  if (!cache.has(key)) cache.set(key, resolve())
  return cache.get(key)!
}

/** صورة المنتج أو الخدمة: مطابقة الاسم ثم كلمات مفتاحية في الاسم. */
export function productImage(name: string): string | null {
  const slug = cached(`p:${name}`, () => bestMatch(name) ?? keywordMatch(name))
  return slug ? imageUrls[slug] ?? null : null
}

/** صورة الفئة: كلمات مفتاحية في اسمها، ثم صورة أول عنصر لها صورة. */
export function categoryImage(name: string, itemNames: string[] = []): string | null {
  const slug = cached(`c:${name}`, () => keywordMatch(name) ?? itemNames.map(bestMatch).find(Boolean) ?? null)
  return slug ? imageUrls[slug] ?? null : null
}
