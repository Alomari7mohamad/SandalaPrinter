import type { CatalogItemType, ServiceCategoryDto, ServiceDto } from './contracts'

/** رئيسية ← ثانوية ← فرعية */
export const MAX_CATEGORY_DEPTH = 3
export const CATEGORY_LEVEL_LABELS = ['فئة رئيسية', 'فئة ثانوية', 'فئة فرعية'] as const

type HierarchyCategory = Pick<ServiceCategoryDto, 'id'> & Partial<Pick<ServiceCategoryDto, 'parentId'>>

/** سلسلة الأسلاف من الفئة الرئيسية حتى الفئة نفسها، مع حماية من الحلقات. */
export function categoryPath<T extends HierarchyCategory>(categories: T[], id: string | null | undefined): T[] {
  const byId = new Map(categories.map((category) => [category.id, category]))
  const path: T[] = []
  const visited = new Set<string>()
  let current = id ? byId.get(id) : undefined
  while (current && !visited.has(current.id)) {
    visited.add(current.id)
    path.unshift(current)
    current = current.parentId ? byId.get(current.parentId) : undefined
  }
  return path
}

/** 1 للرئيسية، 2 للثانوية، 3 للفرعية. */
export function categoryDepth(categories: HierarchyCategory[], id: string): number {
  return categoryPath(categories, id).length
}

/** كل الفئات التي تقع تحت الفئة (بدون الفئة نفسها). */
export function descendantIds(categories: HierarchyCategory[], id: string): Set<string> {
  const result = new Set<string>()
  const queue = [id]
  while (queue.length) {
    const parent = queue.shift()!
    for (const category of categories) {
      if (category.parentId === parent && !result.has(category.id) && category.id !== id) { result.add(category.id); queue.push(category.id) }
    }
  }
  return result
}

/** عدد المستويات تحت الفئة (0 إن لم يكن لها فئات تابعة). */
export function subtreeHeight(categories: HierarchyCategory[], id: string): number {
  const children = categories.filter((category) => category.parentId === id && category.id !== id)
  if (children.length === 0) return 0
  return 1 + Math.max(...children.map((child) => subtreeHeight(categories.filter((category) => category.id !== id), child.id)))
}

/** الفئات التي يمكن أن تكون أبًا للفئة المحددة دون تجاوز ثلاثة مستويات ودون حلقات. */
export function allowedParents<T extends HierarchyCategory & Pick<ServiceCategoryDto, 'itemType'>>(categories: T[], itemType: CatalogItemType, categoryId?: string): T[] {
  const blocked = categoryId ? descendantIds(categories, categoryId) : new Set<string>()
  const height = categoryId ? subtreeHeight(categories, categoryId) : 0
  return categories.filter((category) => category.itemType === itemType && category.id !== categoryId && !blocked.has(category.id)
    && categoryDepth(categories, category.id) + 1 + height <= MAX_CATEGORY_DEPTH)
}

/** ترتيب شجري: كل فئة يليها أبناؤها. */
export function categoryTree<T extends HierarchyCategory & Pick<ServiceCategoryDto, 'sortOrder'>>(categories: T[]): Array<{ category: T; depth: number }> {
  const ids = new Set(categories.map((category) => category.id))
  const ordered: Array<{ category: T; depth: number }> = []
  const visited = new Set<string>()
  const visit = (parentId: string | null, depth: number) => {
    categories.filter((category) => (category.parentId && ids.has(category.parentId) ? category.parentId : null) === parentId)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .forEach((category) => {
        if (visited.has(category.id)) return
        visited.add(category.id)
        ordered.push({ category, depth })
        visit(category.id, depth + 1)
      })
  }
  visit(null, 0)
  return ordered
}

export function categoryPathLabel(categories: Array<HierarchyCategory & Pick<ServiceCategoryDto, 'nameAr'>>, id: string): string {
  return categoryPath(categories, id).map((category) => category.nameAr).join(' › ')
}

export interface CatalogGroup { id: string; name: string; items: ServiceDto[] }
export interface CatalogBranch {
  id: string
  name: string
  /** الفئات الثانوية؛ `items` تشمل كل عناصر الفئة الثانوية وفئاتها الفرعية. */
  children: Array<CatalogGroup & { groups: CatalogGroup[] }>
}

export function catalogBranches(categories: ServiceCategoryDto[], items: ServiceDto[], itemType: CatalogItemType): CatalogBranch[] {
  const typed = categories.filter((category) => category.itemType === itemType)
  const branches = new Map<string, CatalogBranch>()
  for (const item of items) {
    if (item.itemType !== itemType) continue
    const path = categoryPath(typed, item.categoryId)
    const root = path[0]
    const secondary = path[1]
    // أي مستوى أعمق من الثالث (بيانات قديمة) يُعرض ضمن الفئة الفرعية الأقرب.
    const tertiary = path[2]
    const rootId = root?.id ?? 'uncategorized'
    let branch = branches.get(rootId)
    if (!branch) {
      branch = { id: rootId, name: root?.nameAr ?? 'غير مصنف', children: [] }
      branches.set(rootId, branch)
    }
    const leafId = secondary?.id ?? root?.id ?? 'uncategorized'
    let child = branch.children.find((leaf) => leaf.id === leafId)
    if (!child) {
      child = { id: leafId, name: secondary ? secondary.nameAr : 'عام', items: [], groups: [] }
      branch.children.push(child)
    }
    child.items.push(item)
    if (tertiary) {
      let group = child.groups.find((entry) => entry.id === tertiary.id)
      if (!group) { group = { id: tertiary.id, name: tertiary.nameAr, items: [] }; child.groups.push(group) }
      group.items.push(item)
    }
  }
  return [...branches.values()]
}
