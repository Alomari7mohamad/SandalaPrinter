// يستورد صور المنتجات من مشروع موقع المطبعة (sandala_printer_web) إلى التطبيق.
// الاستخدام: node scripts/import-web-catalog-images.mjs ../sandala_printer_web
// ينشئ صورًا مصغرة (WEBP) في src/renderer/src/assets/catalog وملف الربط catalog-images.data.ts.
// لا يلمس قاعدة البيانات؛ ربط الصور بالمنتجات يتم بالاسم عند العرض.
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const web = resolve(process.argv[2] ?? join(root, '..', 'sandala_printer_web'))
if (!existsSync(join(web, 'src', 'data', 'catalog.ts'))) throw new Error(`لم يتم العثور على مشروع الموقع في ${web}`)
const sharp = createRequire(join(web, 'package.json'))('sharp')

async function load(file) {
  const result = await build({ entryPoints: [join(web, 'src', 'data', file)], bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'silent' })
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)
}

const { products } = await load('catalog.ts')
const { categories } = await load('categories.ts')
const outDir = join(root, 'src', 'renderer', 'src', 'assets', 'catalog')
rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

const entries = []
for (const product of products) {
  const image = product.images?.[0]
  if (!image) continue
  const source = join(web, 'public', image.replace(/^\//, ''))
  if (!existsSync(source)) { console.warn(`صورة غير موجودة: ${image}`); continue }
  await sharp(source).resize(320, 320, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toFile(join(outDir, `${product.slug}.webp`))
  const category = categories.find((item) => item.id === product.categoryId)
  entries.push({ slug: product.slug, names: [product.name, product.nameEn].filter(Boolean), category: category?.name ?? '' })
}

const data = `// مُولَّد تلقائيًا بواسطة scripts/import-web-catalog-images.mjs — لا تعدّله يدويًا.
// مصدر الصور: مشروع موقع المطبعة (sandala_printer_web).
export interface WebCatalogImage { slug: string; names: string[]; category: string }
export const WEB_CATALOG_IMAGES: WebCatalogImage[] = ${JSON.stringify(entries, null, 2)}
`
writeFileSync(join(root, 'src', 'renderer', 'src', 'utils', 'catalog-images.data.ts'), data)
console.log(`تم استيراد ${readdirSync(outDir).length} صورة من ${pathToFileURL(web).href}`)
