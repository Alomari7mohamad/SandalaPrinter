import { randomUUID } from 'node:crypto'
import type { PriceRule } from '../../shared/pricing/pricing-types'
import type { MaterialRequirementDto, MaterialRequirementInput, PricingRuleInput, ServiceCategoryDto, ServiceCategoryInput, ServiceDto, ServiceInput } from '../../shared/contracts'
import { getSqlite } from './client'
import { MAX_CATEGORY_DEPTH, categoryDepth, descendantIds, subtreeHeight } from '../../shared/catalog-hierarchy'

interface CategoryRow extends Omit<ServiceCategoryDto, 'active'> { active: number }
interface ServiceRow extends Omit<ServiceDto, 'active'> { active: number }
interface RuleRow extends Omit<PriceRule, 'active'> { active: number }

export function listCategories(): ServiceCategoryDto[] {
  const rows = getSqlite().prepare(`SELECT id, code, name_ar nameAr, active, sort_order sortOrder, item_type itemType, parent_id parentId FROM service_categories WHERE active = 1 ORDER BY sort_order, name_ar`).all() as CategoryRow[]
  return rows.map((row) => ({ ...row, active: Boolean(row.active) }))
}

export function saveCategory(input: ServiceCategoryInput): ServiceCategoryDto {
  const database = getSqlite()
  const id = input.id ?? randomUUID()
  database.transaction(() => {
    const current = input.id ? listCategories().find((category) => category.id === input.id) : undefined
    if (input.id && !current) throw new Error('التصنيف المطلوب غير موجود.')
    const itemType = input.itemType ?? current?.itemType ?? 'SERVICE'
    const parentId = input.parentId === undefined ? current?.parentId ?? null : input.parentId
    if (parentId) {
      const all = listCategories()
      const parent = all.find((category) => category.id === parentId)
      if (!parent || parent.id === id || parent.itemType !== itemType) throw new Error('اختر فئة أب من النوع نفسه.')
      if (descendantIds(all, id).has(parent.id)) throw new Error('لا يمكن نقل الفئة تحت إحدى فئاتها التابعة.')
      if (categoryDepth(all, parent.id) + 1 + subtreeHeight(all, id) > MAX_CATEGORY_DEPTH) throw new Error('الحد الأقصى ثلاثة مستويات: رئيسية ثم ثانوية ثم فرعية.')
    }
    if (database.prepare("SELECT id FROM service_categories WHERE name_ar=? AND item_type=? AND parent_id IS ? AND active=1 AND id<>?").get(input.nameAr,itemType,parentId,id)) throw new Error('يوجد تصنيف بهذا الاسم في المستوى نفسه.')
    if (current) {
      database.prepare('UPDATE service_categories SET name_ar=?,item_type=?,parent_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(input.nameAr,itemType,parentId,id)
      // نقل النوع إلى كل الفئات التابعة (ثانوية وفرعية) وعناصرها.
      const subtree = [...descendantIds(listCategories(), id)]
      for (const childId of subtree) database.prepare('UPDATE service_categories SET item_type=? WHERE id=?').run(itemType,childId)
      for (const categoryId of [id, ...subtree]) database.prepare('UPDATE services SET item_type=? WHERE category_id=?').run(itemType,categoryId)
    } else {
      const sortOrder = Number(database.prepare('SELECT COALESCE(MAX(sort_order),0)+10 FROM service_categories').pluck().get())
      database.prepare('INSERT INTO service_categories (id,code,name_ar,item_type,parent_id,sort_order) VALUES (?,?,?,?,?,?)').run(id,`CUSTOM_${id.replace(/-/g,'').toUpperCase()}`,input.nameAr,itemType,parentId,sortOrder)
    }
  })()
  return listCategories().find((category) => category.id === id)!
}

export function deleteCategory(id: string): void {
  const database = getSqlite()
  database.transaction(() => {
    const category = database.prepare('SELECT name_ar nameAr, parent_id parentId FROM service_categories WHERE id=? AND active=1').get(id) as { nameAr: string; parentId: string | null } | undefined
    if (!category) throw new Error('التصنيف المطلوب غير موجود.')
    database.prepare('UPDATE services SET category_id=NULL, updated_at=CURRENT_TIMESTAMP WHERE category_id=?').run(id)
    // الفئات التابعة تصعد مستوى واحدًا: فرعية الفئة الثانوية تصبح ثانوية تحت الرئيسية نفسها.
    database.prepare('UPDATE service_categories SET parent_id=? WHERE parent_id=?').run(category.parentId,id)
    database.prepare('UPDATE service_categories SET active=0, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(id)
  })()
}

export function listServices(): ServiceDto[] {
  const rows = getSqlite().prepare(`
    SELECT s.id, s.code, s.name_ar nameAr, s.name_he nameHe, s.category_id categoryId, COALESCE(c.name_ar, 'بدون تصنيف') categoryName,
      s.material_type paperType, s.size, s.color_mode colorMode, s.coverage, s.unit,
      s.item_type itemType, NULL supplierId, NULL supplierName,
      s.reorder_point reorderPoint, s.minimum_order_quantity minimumOrderQuantity, s.cost_type costType,
      s.regular_sale_price regularSalePrice, s.offer_sale_price offerSalePrice, s.unit_cost unitCost, s.cost_batch_size costBatchSize, s.active, s.notes,
      COUNT(pr.id) pricingRulesCount, s.created_at createdAt, s.updated_at updatedAt
    FROM services s LEFT JOIN service_categories c ON c.id = s.category_id
    LEFT JOIN pricing_rules pr ON pr.service_id = s.id
    WHERE s.code NOT LIKE 'ARCHIVED-%'
    GROUP BY s.id ORDER BY c.sort_order, s.name_ar
  `).all() as ServiceRow[]
  return rows.map((row) => ({ ...row, active: Boolean(row.active) }))
}

export function getService(id: string): ServiceDto | undefined {
  return listServices().find((service) => service.id === id)
}

export function saveService(input: ServiceInput): ServiceDto {
  const database = getSqlite()
  const id = input.id ?? randomUUID()
  database.transaction(() => {
    if (input.categoryId !== null) {
      const categoryType = database.prepare('SELECT item_type FROM service_categories WHERE id=? AND active=1').pluck().get(input.categoryId)
      if (categoryType !== input.itemType) throw new Error('اختر تصنيفًا مطابقًا لنوع العنصر.')
    } else if (!input.id || !database.prepare('SELECT 1 FROM services WHERE id=? AND category_id IS NULL AND item_type=?').get(input.id, input.itemType)) {
      throw new Error('اختر تصنيفًا للعنصر.')
    }
    if (input.id) {
      database.prepare(`UPDATE services SET code=?, name_ar=?, name_he=?, category_id=?, material_type=?, size=?, color_mode=?, coverage=?, unit=?, item_type=?, supplier_id=NULL, reorder_point=?, minimum_order_quantity=?, cost_type=?, unit_cost=?, cost_batch_size=?, active=?, notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`)
        .run(input.code, input.nameAr, input.nameHe, input.categoryId, input.paperType, input.size, input.colorMode, input.coverage, input.unit, input.itemType, input.reorderPoint, input.minimumOrderQuantity, input.costType, input.unitCost, input.costBatchSize, input.active ? 1 : 0, input.notes, id)
    } else {
      database.prepare(`INSERT INTO services (id, code, name_ar, name_he, category_id, material_type, size, color_mode, coverage, unit, item_type, supplier_id, reorder_point, minimum_order_quantity, cost_type, unit_cost, cost_batch_size, cost_calculation, sale_calculation, active, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, 'COST_STRATEGY', 'PRICING_RULE', ?, ?)`)
        .run(id, input.code, input.nameAr, input.nameHe, input.categoryId, input.paperType, input.size, input.colorMode, input.coverage, input.unit, input.itemType, input.reorderPoint, input.minimumOrderQuantity, input.costType, input.unitCost, input.costBatchSize, input.active ? 1 : 0, input.notes)
    }
    if (input.regularSalePrice !== undefined || input.offerSalePrice !== undefined) {
      const current = database.prepare('SELECT regular_sale_price regularSalePrice,offer_sale_price offerSalePrice FROM services WHERE id=?').get(id) as {regularSalePrice:number|null;offerSalePrice:number|null}
      const regular = input.regularSalePrice === undefined ? current.regularSalePrice : input.regularSalePrice
      const offer = input.offerSalePrice === undefined ? current.offerSalePrice : input.offerSalePrice
      if (offer !== null && regular === null) throw new Error('أدخل سعر البيع قبل سعر العرض.')
      if (input.itemType !== 'PRODUCT' && (regular !== null || offer !== null)) throw new Error('سعر العرض مخصص للمنتجات.')
      if (input.itemType === 'PRODUCT') {
        const rules = listPricingRules(id).filter((rule) => rule.active)
        const simple = rules.length === 1 && ['UNIT_PRICE', 'MIN_QUANTITY'].includes(rules[0]!.ruleType) && rules[0]!.exactQuantity === null && (rules[0]!.minQuantity ?? 1) <= 1 && rules[0]!.maxQuantity === null && rules[0]!.fixedPrice === null && rules[0]!.unitPrice !== null ? rules[0] : undefined
        if (rules.length && !simple) throw new Error('هذا المنتج له شرائح أسعار حسب الكمية. عدّل الشرائح من صفحة الأسعار.')
        const effective = offer ?? regular
        if (effective === null) {
          if (simple) database.prepare('DELETE FROM pricing_rules WHERE id=?').run(simple.id)
        } else if (simple) {
          database.prepare('UPDATE pricing_rules SET sale_unit_price=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(effective,simple.id)
        } else {
          database.prepare("INSERT INTO pricing_rules (id,service_id,type,min_quantity,sale_unit_price,priority,active) VALUES (?,?,'UNIT_PRICE',1,?,10,1)").run(randomUUID(),id,effective)
        }
      }
      database.prepare('UPDATE services SET regular_sale_price=?,offer_sale_price=? WHERE id=?').run(regular,offer,id)
    }
  })()
  const saved = getService(id)
  if (!saved) throw new Error('تعذر حفظ الخدمة.')
  return saved
}

export function setServiceActive(id: string, active: boolean): void {
  const database = getSqlite()
  database.transaction(() => {
    const result = database.prepare('UPDATE services SET active=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(active ? 1 : 0, id)
    if (result.changes === 0) throw new Error('الخدمة المطلوبة غير موجودة.')
  })()
}

export function deleteService(id: string): void {
  const database = getSqlite()
  database.transaction(() => {
    const linkedInventory = database.prepare('SELECT id FROM inventory_items WHERE catalog_service_id=?').get(id) as { id: string } | undefined
    if (linkedInventory) database.prepare('UPDATE inventory_items SET catalog_service_id=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(linkedInventory.id)
    database.prepare('UPDATE order_items SET service_id = NULL WHERE service_id = ?').run(id)
    database.prepare('DELETE FROM pricing_rules WHERE service_id = ?').run(id)
    const result = database.prepare('DELETE FROM services WHERE id = ?').run(id)
    if (result.changes === 0) throw new Error('الخدمة المطلوبة غير موجودة.')
  })()
}

export function listMaterialRequirements(serviceId: string): MaterialRequirementDto[] {
  return getSqlite().prepare(`SELECT r.inventory_item_id inventoryItemId, i.name materialName, i.barcode, i.unit,
    i.quantity currentQuantity, r.quantity_per_unit quantityPerUnit
    FROM service_material_requirements r JOIN inventory_items i ON i.id=r.inventory_item_id
    WHERE r.service_id=? AND i.active=1 ORDER BY i.name`).all(serviceId) as MaterialRequirementDto[]
}

export function saveMaterialRequirements(serviceId: string, requirements: MaterialRequirementInput[]): MaterialRequirementDto[] {
  const database=getSqlite()
  database.transaction(() => {
    if(!database.prepare('SELECT id FROM services WHERE id=?').get(serviceId)) throw new Error('الخدمة المطلوبة غير موجودة.')
    database.prepare('DELETE FROM service_material_requirements WHERE service_id=?').run(serviceId)
    const insert=database.prepare('INSERT INTO service_material_requirements (service_id,inventory_item_id,quantity_per_unit) VALUES (?,?,?)')
    for(const requirement of requirements) insert.run(serviceId,requirement.inventoryItemId,requirement.quantityPerUnit)
  })()
  return listMaterialRequirements(serviceId)
}

export function listPricingRules(serviceId: string): PriceRule[] {
  const rows = getSqlite().prepare(`SELECT id, service_id serviceId, type ruleType, exact_quantity exactQuantity, min_quantity minQuantity, max_quantity maxQuantity, sale_price fixedPrice, sale_unit_price unitPrice, priority, active FROM pricing_rules WHERE service_id=? ORDER BY priority DESC, COALESCE(exact_quantity, min_quantity, 0)`).all(serviceId) as RuleRow[]
  return rows.map((row) => ({ ...row, active: Boolean(row.active) }))
}

export function getPricingRule(id: string): PriceRule | undefined {
  const row = getSqlite().prepare(`SELECT id, service_id serviceId, type ruleType, exact_quantity exactQuantity, min_quantity minQuantity, max_quantity maxQuantity, sale_price fixedPrice, sale_unit_price unitPrice, priority, active FROM pricing_rules WHERE id=?`).get(id) as RuleRow | undefined
  return row ? { ...row, active: Boolean(row.active) } : undefined
}

export function savePricingRule(input: PricingRuleInput): PriceRule {
  const database = getSqlite()
  const id = input.id ?? randomUUID()
  database.transaction(() => {
    if (input.id) {
      database.prepare(`UPDATE pricing_rules SET service_id=?, type=?, exact_quantity=?, min_quantity=?, max_quantity=?, sale_price=?, sale_unit_price=?, priority=?, active=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`)
        .run(input.serviceId, input.ruleType, input.exactQuantity, input.minQuantity, input.maxQuantity, input.fixedPrice, input.unitPrice, input.priority, input.active ? 1 : 0, id)
    } else {
      database.prepare(`INSERT INTO pricing_rules (id, service_id, type, exact_quantity, min_quantity, max_quantity, sale_price, sale_unit_price, priority, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, input.serviceId, input.ruleType, input.exactQuantity, input.minQuantity, input.maxQuantity, input.fixedPrice, input.unitPrice, input.priority, input.active ? 1 : 0)
    }
  })()
  const saved = getPricingRule(id)
  if (!saved) throw new Error('تعذر حفظ قاعدة السعر.')
  return saved
}

export function setPricingRuleActive(id: string, active: boolean): void {
  const result = getSqlite().prepare('UPDATE pricing_rules SET active=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(active ? 1 : 0, id)
  if (result.changes === 0) throw new Error('قاعدة السعر المطلوبة غير موجودة.')
}

export function deletePricingRule(id: string): void {
  const result = getSqlite().prepare('DELETE FROM pricing_rules WHERE id=?').run(id)
  if (result.changes === 0) throw new Error('قاعدة السعر المطلوبة غير موجودة.')
}
