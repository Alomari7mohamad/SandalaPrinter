import { useConfirm } from '../components/ConfirmationProvider'
import { Edit3, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { CatalogItemType, ServiceCategoryDto, ServiceDto } from '../../../shared/contracts'
import { productCounts } from '../../../shared/product-counts'
import { formatNumber } from '../utils/format'
import { CategoryDialog } from '../components/CategoryDialog'
import { PageHeader } from '../components/PageHeader'
import { getArabicError } from '../utils/errors'
import { CATEGORY_LEVEL_LABELS, MAX_CATEGORY_DEPTH, categoryPathLabel, categoryTree, descendantIds } from '../../../shared/catalog-hierarchy'

export function CategoriesPage() {
  const confirm = useConfirm()
  const [categories, setCategories] = useState<ServiceCategoryDto[]>([])
  const [items, setItems] = useState<ServiceDto[]>([])
  const [loading, setLoading] = useState(true)
  const [itemType, setItemType] = useState<CatalogItemType>('PRODUCT')
  const [mainId, setMainId] = useState('')
  const [editing, setEditing] = useState<ServiceCategoryDto | 'new' | null>(null)
  const [newParentId, setNewParentId] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')

  const load = async () => {
    try {
      const [groups, services] = await Promise.all([window.desktopApi.catalog.listCategories(), window.desktopApi.catalog.listServices()])
      setCategories(groups); setItems(services)
    } catch (cause) {
      setError(getArabicError(cause, 'تعذر تحميل التصنيفات.'))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    const reload = () => { void load() }
    reload()
    window.addEventListener('sandala:catalog-changed', reload)
    return () => window.removeEventListener('sandala:catalog-changed', reload)
  }, [])
  const counts = productCounts(categories, items)

  const removeCategory = async (category: ServiceCategoryDto) => {
    if (deleting || !await confirm(`هل تريد حذف «${category.nameAr}»؟\nتنتقل عناصرها إلى «غير مصنف»، وتصعد فئاتها التابعة مستوى واحدًا.`)) return
    setDeleting(true)
    setError('')
    try {
      await window.desktopApi.catalog.deleteCategory(category.id)
      if (mainId === category.id) setMainId('')
      await load()
      window.dispatchEvent(new Event('sandala:catalog-changed'))
    } catch (cause) {
      setError(getArabicError(cause, 'تعذر حذف التصنيف.'))
    } finally {
      setDeleting(false)
    }
  }

  const roots = categories.filter((category) => category.itemType === itemType && !category.parentId)
  const typed = categories.filter((category) => category.itemType === itemType)
  const mainSubtree = mainId ? descendantIds(typed, mainId) : null
  const visible = categoryTree(typed).filter(({ category }) => !mainSubtree || category.id === mainId || mainSubtree.has(category.id))
  const openNew = (parentId = '') => { setNewParentId(parentId); setEditing('new') }

  return <div className="page categories-page">
    <PageHeader title="التصنيفات" subtitle="الفئات الرئيسية والثانوية والفرعية للمنتجات والخدمات"
      action={<button className="primary-button" disabled={loading || deleting} onClick={() => openNew()}><Plus size={18} /> إضافة تصنيف</button>} />
    <section className="panel catalog-panel">
      <div className="catalog-type-tabs" role="group" aria-label="نوع التصنيفات">
        <button className={itemType === 'PRODUCT' ? 'active' : ''} aria-pressed={itemType === 'PRODUCT'} onClick={() => { setItemType('PRODUCT'); setMainId('') }}>تصنيفات المنتجات</button>
        <button className={itemType === 'SERVICE' ? 'active' : ''} aria-pressed={itemType === 'SERVICE'} onClick={() => { setItemType('SERVICE'); setMainId('') }}>تصنيفات الخدمات</button>
      </div>
      <div className="filters-bar"><label>الفئة الرئيسية<select value={mainId} onChange={(event) => setMainId(event.target.value)}><option value="">كل الفئات الرئيسية</option>{roots.map((category) => <option key={category.id} value={category.id}>{category.nameAr}</option>)}</select></label></div>
      {error && <div className="alert error" role="alert">{error}</div>}
      {loading ? <div className="table-state">جارٍ تحميل التصنيفات...</div> : <table className="data-table category-tree-table">
        <thead><tr><th>التصنيف</th><th>المستوى</th>{itemType === 'PRODUCT' && <th>عدد المنتجات</th>}<th>الإجراءات</th></tr></thead>
        <tbody>{visible.map(({ category, depth }) => <tr key={category.id} className={`category-level-${depth + 1} ${depth === 0 ? 'category-root' : 'category-child'}`}>
          <td><div className="category-name-cell">{depth > 0 && <span className="category-branch-line" aria-hidden="true">{depth === 2 ? '└──' : '└'}</span>}<div><b>{category.nameAr}</b>{depth > 0 && <small>{categoryPathLabel(categories, category.parentId!)}</small>}</div></div></td>
          <td><span className={`category-level-badge level-${Math.min(depth + 1, 3)}`}>{CATEGORY_LEVEL_LABELS[Math.min(depth, 2)]}</span></td>
          {itemType === 'PRODUCT' && <td><article className="category-product-count" aria-label={`عدد منتجات ${category.nameAr}`} data-category-count={category.id}><strong dir="ltr">{formatNumber(counts.byCategory[category.id] ?? 0)}</strong><span>منتج</span></article></td>}
          <td><div className="page-header-actions">
            {depth + 1 < MAX_CATEGORY_DEPTH && <button className="secondary-button add-subcategory-button" disabled={deleting} title={depth === 0 ? 'إضافة فئة ثانوية' : 'إضافة فئة فرعية'} onClick={() => openNew(category.id)}><Plus size={16} /> {depth === 0 ? 'ثانوية' : 'فرعية'}</button>}
            <button className="secondary-button" disabled={deleting} onClick={() => setEditing(category)}><Edit3 size={16} /> تعديل</button>
            <button className="danger-button" disabled={deleting} aria-label={`حذف تصنيف ${category.nameAr}`} onClick={() => void removeCategory(category)}><Trash2 size={16} /> حذف</button>
          </div></td>
        </tr>)}{visible.length === 0 && <tr><td colSpan={itemType === 'PRODUCT' ? 4 : 3} className="table-state">أضف فئة رئيسية أو ثانوية لهذا النوع.</td></tr>}</tbody>
      </table>}
    </section>
    {editing && <CategoryDialog category={editing === 'new' ? undefined : editing} categories={categories} initialItemType={itemType} initialParentId={editing === 'new' ? newParentId : ''} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load() }} />}
  </div>
}
