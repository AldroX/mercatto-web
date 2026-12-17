import Decimal from 'decimal.js';
import {
  ActiveRatesMap,
  computeCupSalePriceFromUsd,
  computeFourCurrencyPrices,
  computeFxConversionGainLoss,
  computeHistoricalOrderProfit,
  computePresentationUnitCost,
  convertCurrency,
  convertQuantity,
  CurrencyCode,
  d,
  normalizeDecimalString,
  RateRecord,
  resolveAllActiveRates,
  simulatePriceImpact,
  UnitCode,
} from '../business-engine';
import { ComerciaDatabase, mapStorageError } from '../database/db';
import {
  AppSettings,
  CashMovementEntity,
  CategoryEntity,
  ComboEntity,
  ComboItemEntity,
  CompetitorEntity,
  CompetitorPriceEntity,
  CostBaseStrategy,
  CustomerEntity,
  DeliveryZoneEntity,
  ExchangeRateEntity,
  ExpenseEntity,
  OrderEntity,
  OrderItemEntity,
  OrderStatus,
  PaymentEntity,
  ProductEntity,
  PurchaseEntity,
  PurchaseItemEntity,
  PurchasePriceEntity,
  StockEntity,
  StockMovementEntity,
  StockMovementType,
  StoreEntity,
  SupplierEntity,
} from '../database/entities';
import { compressImageFile } from '../utils/imageCompression';

function newId(): string {
  return crypto.randomUUID();
}

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Domain Services & Repositories coordinated through Dependency Injection.
 * Presentation layers MUST ONLY interact with these methods—never with Dexie directly.
 */
export class CommercialUseCases {
  constructor(private readonly db: ComerciaDatabase) {}

  // ---------------- SETTINGS & RATES ----------------
  async getSettings(): Promise<AppSettings> {
    const s = await this.db.settings.get('default');
    if (!s) throw new Error('Configuración inicial no encontrada.');
    return s;
  }

  async updateSettings(patch: Partial<Omit<AppSettings, 'id'>>): Promise<AppSettings> {
    try {
      return await this.db.transaction('rw', [this.db.settings, this.db.auditLogs], async () => {
        const current = await this.getSettings();
        const updated: AppSettings = {
          ...current,
          ...patch,
          id: 'default',
          updatedAt: nowIso(),
        };
        await this.db.settings.put(updated);
        await this.addAudit('settings', 'default', 'update', 'Actualización de ajustes comerciales');
        return updated;
      });
    } catch (e) {
      throw mapStorageError(e);
    }
  }

  async listRates(): Promise<ExchangeRateEntity[]> {
    return this.db.exchangeRates.orderBy('effectiveAt').reverse().toArray();
  }

  async getActiveRates(targetIso?: string): Promise<ActiveRatesMap> {
    const rates = await this.db.exchangeRates.toArray();
    return resolveAllActiveRates(rates as RateRecord[], targetIso);
  }

  async addExchangeRate(input: {
    currency: Exclude<CurrencyCode, 'CUP'>;
    rateToCup: string;
    effectiveAt: string;
    notes?: string;
    recalculateAutoPrices?: boolean;
  }): Promise<{ rate: ExchangeRateEntity; updatedProducts: number; updatedCombos: number }> {
    if (d(input.rateToCup).lte(0)) {
      throw new Error('La tasa de cambio debe ser mayor que cero.');
    }

    try {
      return await this.db.transaction(
        'rw',
        [this.db.exchangeRates, this.db.products, this.db.combos, this.db.comboItems, this.db.settings, this.db.auditLogs],
        async () => {
          const now = nowIso();
          const rate: ExchangeRateEntity = {
            id: newId(),
            currency: input.currency,
            rateToCup: normalizeDecimalString(input.rateToCup, 6),
            effectiveAt: input.effectiveAt || now,
            notes: input.notes?.trim() || undefined,
            createdAt: now,
          };
          await this.db.exchangeRates.add(rate);
          await this.addAudit(
            'exchange_rate',
            rate.id,
            'create',
            `Nueva tasa ${rate.currency}/CUP = ${rate.rateToCup}`
          );

          let updatedProducts = 0;
          let updatedCombos = 0;

          if (input.recalculateAutoPrices) {
            const counts = await this.recalculateAutomaticPricesInternal();
            updatedProducts = counts.updatedProducts;
            updatedCombos = counts.updatedCombos;
          }

          return { rate, updatedProducts, updatedCombos };
        }
      );
    } catch (e) {
      throw mapStorageError(e);
    }
  }

  async previewRateImpact(candidateRates: Partial<Record<Exclude<CurrencyCode, 'CUP'>, string>>, candidateSurcharge?: string) {
    const settings = await this.getSettings();
    const active = await this.getActiveRates();
    const nextRates: ActiveRatesMap = {
      CUP: active.CUP,
      USD: candidateRates.USD ? d(candidateRates.USD) : active.USD,
      EUR: candidateRates.EUR ? d(candidateRates.EUR) : active.EUR,
      USDT: candidateRates.USDT ? d(candidateRates.USDT) : active.USDT,
    };
    const surcharge = candidateSurcharge ?? settings.cupUsdSurcharge;
    const products = await this.db.products.filter((p) => !p.archived).toArray();
    const combos = await this.db.combos.filter((c) => !c.archived).toArray();

    return simulatePriceImpact(
      [
        ...products.map((p) => ({
          entityType: 'product' as const,
          id: p.id,
          name: p.name,
          isManualPrice: p.isManualPrice,
          currentPriceCup: p.priceCup,
          currentPriceUsd: p.priceUsd,
          costUsd: p.replacementCostUsd,
          targetProfitPct: p.targetProfitPct,
          mode: settings.profitMode,
          minProfitPct: settings.minProductProfitPct,
        })),
        ...combos.map((c) => ({
          entityType: 'combo' as const,
          id: c.id,
          name: c.name,
          isManualPrice: c.isManualPrice,
          currentPriceCup: c.priceCup,
          currentPriceUsd: c.priceUsd,
          costUsd: c.costUsd,
          targetProfitPct: c.targetProfitPct,
          mode: settings.profitMode,
          minProfitPct: settings.minComboProfitPct,
        })),
      ],
      {
        rates: nextRates,
        cupUsdSurcharge: surcharge,
        roundingRules: settings.roundingRules,
      }
    );
  }

  async recalculateAllAutomaticPrices(): Promise<{ updatedProducts: number; updatedCombos: number }> {
    return this.db.transaction(
      'rw',
      [this.db.exchangeRates, this.db.products, this.db.combos, this.db.comboItems, this.db.settings, this.db.auditLogs],
      async () => this.recalculateAutomaticPricesInternal()
    );
  }

  private async recalculateAutomaticPricesInternal(): Promise<{ updatedProducts: number; updatedCombos: number }> {
    const settings = await this.getSettings();
    const rates = await this.getActiveRates();
    const products = await this.db.products.toArray();
    let updatedProducts = 0;

    for (const p of products) {
      if (p.archived || p.isManualPrice) continue;
      const calc = computeFourCurrencyPrices({
        costUsd: p.replacementCostUsd,
        targetProfitPct: p.targetProfitPct,
        mode: settings.profitMode,
        minProfitPct: settings.minProductProfitPct,
        rates,
        cupUsdSurcharge: settings.cupUsdSurcharge,
        roundingRules: settings.roundingRules,
      });

      await this.db.products.update(p.id, {
        priceCup: normalizeDecimalString(calc.roundedPrices.CUP, 2),
        priceUsd: normalizeDecimalString(calc.roundedPrices.USD, 2),
        priceEur: normalizeDecimalString(calc.roundedPrices.EUR, 2),
        priceUsdt: normalizeDecimalString(calc.roundedPrices.USDT, 2),
        updatedAt: nowIso(),
      });
      updatedProducts++;
    }

    const updatedProductList = await this.db.products.toArray();
    const productMap = new Map(updatedProductList.map((p) => [p.id, p]));
    const combos = await this.db.combos.toArray();
    const allComboItems = await this.db.comboItems.toArray();
    let updatedCombos = 0;

    for (const combo of combos) {
      if (combo.archived) continue;
      const items = allComboItems.filter((ci) => ci.comboId === combo.id);
      let comboCostUsd = new Decimal(0);
      for (const item of items) {
        const prod = productMap.get(item.productId);
        if (!prod) continue;
        const qtyInProdUnit = convertQuantity(item.quantity, item.unit, prod.unit);
        comboCostUsd = comboCostUsd.plus(qtyInProdUnit.times(d(prod.replacementCostUsd)));
      }
      const comboCostCup = convertCurrency(comboCostUsd, 'USD', 'CUP', rates);

      if (combo.isManualPrice) {
        // Still refresh combo replacement cost without touching manual price
        await this.db.combos.update(combo.id, {
          costUsd: normalizeDecimalString(comboCostUsd, 6),
          costCup: normalizeDecimalString(comboCostCup, 2),
          updatedAt: nowIso(),
        });
        continue;
      }

      const calc = computeFourCurrencyPrices({
        costUsd: comboCostUsd,
        targetProfitPct: combo.targetProfitPct,
        mode: settings.profitMode,
        minProfitPct: settings.minComboProfitPct,
        rates,
        cupUsdSurcharge: settings.cupUsdSurcharge,
        roundingRules: settings.roundingRules,
      });

      await this.db.combos.update(combo.id, {
        costUsd: normalizeDecimalString(comboCostUsd, 6),
        costCup: normalizeDecimalString(comboCostCup, 2),
        priceCup: normalizeDecimalString(calc.roundedPrices.CUP, 2),
        priceUsd: normalizeDecimalString(calc.roundedPrices.USD, 2),
        priceEur: normalizeDecimalString(calc.roundedPrices.EUR, 2),
        priceUsdt: normalizeDecimalString(calc.roundedPrices.USDT, 2),
        updatedAt: nowIso(),
      });
      updatedCombos++;
    }

    return { updatedProducts, updatedCombos };
  }

  // ---------------- IMAGES (BLOB) ----------------
  async saveCompressedImage(
    ownerType: 'product' | 'category',
    ownerId: string,
    file: File
  ): Promise<string> {
    const compressed = await compressImageFile(file);
    const id = newId();
    await this.db.images.put({
      id,
      ownerType,
      ownerId,
      mimeType: compressed.mimeType,
      blob: compressed.blob,
      sizeBytes: compressed.sizeBytes,
      width: compressed.width,
      height: compressed.height,
      createdAt: nowIso(),
    });
    return id;
  }

  async getImageBlobUrl(imageId?: string): Promise<string | null> {
    if (!imageId) return null;
    const asset = await this.db.images.get(imageId);
    if (!asset) return null;
    return URL.createObjectURL(asset.blob);
  }

  async listAllImages() {
    return this.db.images.toArray();
  }

  // ---------------- CATEGORIES ----------------
  async listCategories(): Promise<CategoryEntity[]> {
    return this.db.categories.orderBy('name').toArray();
  }

  async saveCategory(input: { id?: string; name: string; description?: string }): Promise<CategoryEntity> {
    const name = input.name.trim();
    if (!name) throw new Error('El nombre de la categoría es obligatorio.');
    const now = nowIso();
    if (input.id) {
      const existing = await this.db.categories.get(input.id);
      if (!existing) throw new Error('Categoría no encontrada.');
      const updated = { ...existing, name, description: input.description?.trim(), updatedAt: now };
      await this.db.categories.put(updated);
      return updated;
    }
    const created: CategoryEntity = {
      id: newId(),
      name,
      description: input.description?.trim(),
      createdAt: now,
      updatedAt: now,
    };
    await this.db.categories.add(created);
    return created;
  }

  async deleteCategory(id: string): Promise<void> {
    const count = await this.db.products.where('categoryId').equals(id).count();
    if (count > 0) {
      throw new Error('No se puede eliminar la categoría porque tiene productos asociados.');
    }
    await this.db.categories.delete(id);
  }

  // ---------------- PRODUCTS ----------------
  async listProducts(includeArchived = false): Promise<ProductEntity[]> {
    const all = await this.db.products.orderBy('createdAt').reverse().toArray();
    return includeArchived ? all : all.filter((p) => !p.archived);
  }

  async saveProduct(input: {
    id?: string;
    name: string;
    sku?: string;
    categoryId: string;
    unit: UnitCode;
    isBasicProduct: boolean;
    costStrategy: CostBaseStrategy;
    manualCostUsd: string;
    targetProfitPct: string;
    isManualPrice: boolean;
    manualPriceCurrency?: CurrencyCode;
    manualPriceAmount?: string;
    minStock: string;
    initialStock?: string;
    imageFile?: File | null;
    notes?: string;
  }): Promise<ProductEntity> {
    if (!input.name.trim()) throw new Error('El nombre del producto es obligatorio.');
    if (!input.categoryId) throw new Error('Selecciona una categoría válida.');
    if (d(input.manualCostUsd).lt(0)) throw new Error('El costo no puede ser negativo.');
    if (d(input.minStock).lt(0)) throw new Error('El stock mínimo no puede ser negativo.');

    try {
      return await this.db.transaction(
        'rw',
        [
          this.db.products,
          this.db.stocks,
          this.db.stockMovements,
          this.db.images,
          this.db.settings,
          this.db.exchangeRates,
          this.db.purchasePrices,
          this.db.auditLogs,
        ],
        async () => {
          const settings = await this.getSettings();
          const rates = await this.getActiveRates();
          const now = nowIso();
          const id = input.id || newId();
          const existing = input.id ? await this.db.products.get(input.id) : undefined;

          let imageId = existing?.imageId;
          if (input.imageFile) {
            if (imageId) await this.db.images.delete(imageId);
            imageId = await this.saveCompressedImage('product', id, input.imageFile);
          }

          // Determine replacement cost according to strategy
          const logs = await this.db.purchasePrices.where('productId').equals(id).toArray();
          let replacementCostUsd = d(input.manualCostUsd);
          if (input.costStrategy === 'latest' && logs.length > 0) {
            const latest = [...logs].sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt))[0];
            replacementCostUsd = d(latest.unitCostUsd);
          } else if (input.costStrategy === 'cheapest' && logs.length > 0) {
            replacementCostUsd = logs.reduce(
              (min, item) => (d(item.unitCostUsd).lt(min) ? d(item.unitCostUsd) : min),
              d(logs[0].unitCostUsd)
            );
          }

          const manualPrice =
            input.isManualPrice && input.manualPriceAmount && input.manualPriceCurrency
              ? { currency: input.manualPriceCurrency, amount: input.manualPriceAmount }
              : null;

          const pricing = computeFourCurrencyPrices({
            costUsd: replacementCostUsd,
            targetProfitPct: input.targetProfitPct,
            mode: settings.profitMode,
            minProfitPct: settings.minProductProfitPct,
            rates,
            cupUsdSurcharge: settings.cupUsdSurcharge,
            roundingRules: settings.roundingRules,
            manualPrice,
          });

          const product: ProductEntity = {
            id,
            name: input.name.trim(),
            sku: input.sku?.trim() || undefined,
            categoryId: input.categoryId,
            unit: input.unit,
            isBasicProduct: input.isBasicProduct,
            costStrategy: input.costStrategy,
            manualCostUsd: normalizeDecimalString(input.manualCostUsd, 6),
            historicalCostUsd: existing?.historicalCostUsd ?? normalizeDecimalString(replacementCostUsd, 6),
            replacementCostUsd: normalizeDecimalString(replacementCostUsd, 6),
            targetProfitPct: normalizeDecimalString(input.targetProfitPct, 2),
            isManualPrice: input.isManualPrice,
            manualPriceCurrency: input.isManualPrice ? input.manualPriceCurrency : undefined,
            manualPriceAmount: input.isManualPrice && input.manualPriceAmount ? normalizeDecimalString(input.manualPriceAmount, 2) : undefined,
            priceCup: normalizeDecimalString(pricing.roundedPrices.CUP, 2),
            priceUsd: normalizeDecimalString(pricing.roundedPrices.USD, 2),
            priceEur: normalizeDecimalString(pricing.roundedPrices.EUR, 2),
            priceUsdt: normalizeDecimalString(pricing.roundedPrices.USDT, 2),
            minStock: normalizeDecimalString(input.minStock, 3),
            imageId,
            archived: existing?.archived ?? false,
            notes: input.notes?.trim() || undefined,
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          };

          await this.db.products.put(product);

          // Ensure Stock record exists; if creating with initialStock > 0, record movement!
          const existingStock = await this.db.stocks.where('productId').equals(id).first();
          if (!existingStock) {
            const initQty = d(input.initialStock ?? 0);
            const stock: StockEntity = {
              id: newId(),
              productId: id,
              quantityOnHand: normalizeDecimalString(initQty, 4),
              minStock: product.minStock,
              updatedAt: now,
            };
            await this.db.stocks.add(stock);
            if (initQty.gt(0)) {
              await this.db.stockMovements.add({
                id: newId(),
                productId: id,
                type: 'adjustment_in',
                quantityDelta: normalizeDecimalString(initQty, 4),
                balanceAfter: normalizeDecimalString(initQty, 4),
                reason: 'Inventario inicial al registrar producto',
                sourceType: 'manual',
                movedAt: now,
                createdAt: now,
              });
            }
          } else {
            await this.db.stocks.update(existingStock.id, {
              minStock: product.minStock,
              updatedAt: now,
            });
          }

          await this.addAudit('product', id, existing ? 'update' : 'create', `Producto: ${product.name}`);
          return product;
        }
      );
    } catch (e) {
      throw mapStorageError(e);
    }
  }

  async archiveProduct(productId: string, archived = true): Promise<void> {
    await this.db.products.update(productId, { archived, updatedAt: nowIso() });
    await this.addAudit('product', productId, archived ? 'archive' : 'restore', 'Cambio de estado de archivo');
  }

  // ---------------- PURCHASE PRICE OBSERVATIONS ----------------
  async listPurchasePrices(productId?: string): Promise<PurchasePriceEntity[]> {
    if (productId) {
      const list = await this.db.purchasePrices.where('productId').equals(productId).toArray();
      return list.sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt));
    }
    return this.db.purchasePrices.orderBy('observedAt').reverse().toArray();
  }

  async recordPurchasePriceObservation(input: {
    productId: string;
    storeId?: string;
    supplierId?: string;
    currency: CurrencyCode;
    presentation: 'unit' | 'package';
    quantity: string;
    unitsPerPackage: string;
    itemUnit: UnitCode;
    netContentPerItem: string;
    totalPrice: string;
    observedAt: string;
    notes?: string;
  }): Promise<PurchasePriceEntity> {
    const product = await this.db.products.get(input.productId);
    if (!product) throw new Error('Producto no encontrado.');

    const rates = await this.getActiveRates(input.observedAt);
    const breakdown = computePresentationUnitCost(
      {
        totalPrice: input.totalPrice,
        currency: input.currency,
        presentation: input.presentation,
        quantity: input.quantity,
        unitsPerPackage: input.unitsPerPackage,
        itemUnit: input.itemUnit,
        netContentPerItem: input.netContentPerItem,
      },
      rates,
      product.unit
    );

    const now = nowIso();
    const record: PurchasePriceEntity = {
      id: newId(),
      productId: input.productId,
      storeId: input.storeId || undefined,
      supplierId: input.supplierId || undefined,
      currency: input.currency,
      appliedRateToCup: normalizeDecimalString(rates[input.currency], 6),
      presentation: input.presentation,
      quantity: normalizeDecimalString(input.quantity, 4),
      unitsPerPackage: normalizeDecimalString(input.unitsPerPackage, 4),
      itemUnit: input.itemUnit,
      netContentPerItem: normalizeDecimalString(input.netContentPerItem, 4),
      totalPrice: normalizeDecimalString(input.totalPrice, 2),
      unitCostUsd: normalizeDecimalString(breakdown.costPerBaseUnitInUsd, 6),
      unitCostCup: normalizeDecimalString(breakdown.costPerBaseUnitInCup, 2),
      observedAt: input.observedAt || now,
      notes: input.notes?.trim() || undefined,
      createdAt: now,
    };

    await this.db.transaction('rw', [this.db.purchasePrices, this.db.products, this.db.settings, this.db.exchangeRates], async () => {
      await this.db.purchasePrices.add(record);
      await this.refreshProductReplacementCost(input.productId);
    });

    return record;
  }

  private async refreshProductReplacementCost(productId: string): Promise<void> {
    const product = await this.db.products.get(productId);
    if (!product) return;

    const logs = await this.db.purchasePrices.where('productId').equals(productId).toArray();
    let nextCostUsd = d(product.manualCostUsd);
    if (product.costStrategy === 'latest' && logs.length > 0) {
      const latest = [...logs].sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt))[0];
      nextCostUsd = d(latest.unitCostUsd);
    } else if (product.costStrategy === 'cheapest' && logs.length > 0) {
      nextCostUsd = logs.reduce(
        (min, item) => (d(item.unitCostUsd).lt(min) ? d(item.unitCostUsd) : min),
        d(logs[0].unitCostUsd)
      );
    }

    const patch: Partial<ProductEntity> = {
      replacementCostUsd: normalizeDecimalString(nextCostUsd, 6),
      updatedAt: nowIso(),
    };

    if (!product.isManualPrice) {
      const settings = await this.getSettings();
      const rates = await this.getActiveRates();
      const calc = computeFourCurrencyPrices({
        costUsd: nextCostUsd,
        targetProfitPct: product.targetProfitPct,
        mode: settings.profitMode,
        minProfitPct: settings.minProductProfitPct,
        rates,
        cupUsdSurcharge: settings.cupUsdSurcharge,
        roundingRules: settings.roundingRules,
      });
      patch.priceCup = normalizeDecimalString(calc.roundedPrices.CUP, 2);
      patch.priceUsd = normalizeDecimalString(calc.roundedPrices.USD, 2);
      patch.priceEur = normalizeDecimalString(calc.roundedPrices.EUR, 2);
      patch.priceUsdt = normalizeDecimalString(calc.roundedPrices.USDT, 2);
    }

    await this.db.products.update(productId, patch);
  }

  // ---------------- SUPPLIERS, STORES & PURCHASES ----------------
  async listSuppliers(): Promise<SupplierEntity[]> {
    return this.db.suppliers.orderBy('name').toArray();
  }

  async saveSupplier(input: Partial<SupplierEntity> & { name: string }): Promise<SupplierEntity> {
    if (!input.name.trim()) throw new Error('El nombre del proveedor es obligatorio.');
    const now = nowIso();
    const entity: SupplierEntity = {
      id: input.id || newId(),
      name: input.name.trim(),
      contactName: input.contactName?.trim(),
      phone: input.phone?.trim(),
      email: input.email?.trim(),
      address: input.address?.trim(),
      notes: input.notes?.trim(),
      createdAt: input.createdAt || now,
      updatedAt: now,
    };
    await this.db.suppliers.put(entity);
    return entity;
  }

  async listStores(): Promise<StoreEntity[]> {
    return this.db.stores.orderBy('name').toArray();
  }

  async saveStore(input: Partial<StoreEntity> & { name: string }): Promise<StoreEntity> {
    if (!input.name.trim()) throw new Error('El nombre del comercio es obligatorio.');
    const now = nowIso();
    const entity: StoreEntity = {
      id: input.id || newId(),
      name: input.name.trim(),
      location: input.location?.trim(),
      supplierId: input.supplierId || undefined,
      notes: input.notes?.trim(),
      createdAt: input.createdAt || now,
      updatedAt: now,
    };
    await this.db.stores.put(entity);
    return entity;
  }

  async listPurchases(): Promise<{ purchases: PurchaseEntity[]; items: PurchaseItemEntity[] }> {
    const [purchases, items] = await Promise.all([
      this.db.purchases.orderBy('purchasedAt').reverse().toArray(),
      this.db.purchaseItems.toArray(),
    ]);
    return { purchases, items };
  }

  async createAndConfirmPurchase(input: {
    supplierId?: string;
    storeId?: string;
    currency: CurrencyCode;
    extraExpenses: string;
    deductFromCash: boolean;
    purchasedAt: string;
    confirmImmediately: boolean;
    notes?: string;
    items: Array<{
      productId: string;
      presentation: 'unit' | 'package';
      quantity: string;
      unitsPerPackage: string;
      itemUnit: UnitCode;
      netContentPerItem: string;
      totalPrice: string;
    }>;
  }): Promise<PurchaseEntity> {
    if (input.items.length === 0) throw new Error('Agrega al menos un producto a la compra.');

    try {
      return await this.db.transaction(
        'rw',
        [
          this.db.purchases,
          this.db.purchaseItems,
          this.db.purchasePrices,
          this.db.products,
          this.db.stocks,
          this.db.stockMovements,
          this.db.cashRegisters,
          this.db.cashMovements,
          this.db.exchangeRates,
          this.db.settings,
          this.db.auditLogs,
        ],
        async () => {
          const now = nowIso();
          const purchasedAt = input.purchasedAt || now;
          const rates = await this.getActiveRates(purchasedAt);
          const purchaseId = newId();
          const extra = d(input.extraExpenses || 0);

          let subtotal = new Decimal(0);
          for (const it of input.items) {
            subtotal = subtotal.plus(d(it.totalPrice));
          }
          const total = subtotal.plus(extra);
          const totalCup = convertCurrency(total, input.currency, 'CUP', rates);
          const totalUsd = convertCurrency(total, input.currency, 'USD', rates);

          const purchase: PurchaseEntity = {
            id: purchaseId,
            supplierId: input.supplierId || undefined,
            storeId: input.storeId || undefined,
            currency: input.currency,
            appliedRateToCup: normalizeDecimalString(rates[input.currency], 6),
            extraExpenses: normalizeDecimalString(extra, 2),
            subtotal: normalizeDecimalString(subtotal, 2),
            total: normalizeDecimalString(total, 2),
            totalCup: normalizeDecimalString(totalCup, 2),
            totalUsd: normalizeDecimalString(totalUsd, 6),
            status: 'draft',
            deductFromCash: input.deductFromCash,
            purchasedAt,
            notes: input.notes?.trim() || undefined,
            createdAt: now,
            updatedAt: now,
          };

          await this.db.purchases.add(purchase);

          // Allocate extra expenses proportionally by line item price
          for (const it of input.items) {
            const prod = await this.db.products.get(it.productId);
            if (!prod) throw new Error(`Producto no encontrado: ${it.productId}`);

            const linePrice = d(it.totalPrice);
            const shareExtra = subtotal.gt(0) ? extra.times(linePrice.div(subtotal)) : new Decimal(0);

            const breakdown = computePresentationUnitCost(
              {
                totalPrice: it.totalPrice,
                currency: input.currency,
                presentation: it.presentation,
                quantity: it.quantity,
                unitsPerPackage: it.unitsPerPackage,
                itemUnit: it.itemUnit,
                netContentPerItem: it.netContentPerItem,
                extraExpensesInCurrency: shareExtra,
              },
              rates,
              prod.unit
            );

            const itemEntity: PurchaseItemEntity = {
              id: newId(),
              purchaseId,
              productId: it.productId,
              presentation: it.presentation,
              quantity: normalizeDecimalString(it.quantity, 4),
              unitsPerPackage: normalizeDecimalString(it.unitsPerPackage, 4),
              itemUnit: it.itemUnit,
              netContentPerItem: normalizeDecimalString(it.netContentPerItem, 4),
              totalPrice: normalizeDecimalString(linePrice, 2),
              computedUnitCostUsd: normalizeDecimalString(breakdown.costPerBaseUnitInUsd, 6),
              computedUnitCostCup: normalizeDecimalString(breakdown.costPerBaseUnitInCup, 2),
              quantityInProductUnit: normalizeDecimalString(breakdown.totalBaseUnits, 4),
            };
            await this.db.purchaseItems.add(itemEntity);
          }

          if (input.confirmImmediately) {
            return await this.confirmPurchaseInternal(purchaseId);
          }
          return purchase;
        }
      );
    } catch (e) {
      throw mapStorageError(e);
    }
  }

  async confirmPurchase(purchaseId: string): Promise<PurchaseEntity> {
    try {
      return await this.db.transaction(
        'rw',
        [
          this.db.purchases,
          this.db.purchaseItems,
          this.db.purchasePrices,
          this.db.products,
          this.db.stocks,
          this.db.stockMovements,
          this.db.cashRegisters,
          this.db.cashMovements,
          this.db.exchangeRates,
          this.db.settings,
          this.db.auditLogs,
        ],
        async () => this.confirmPurchaseInternal(purchaseId)
      );
    } catch (e) {
      throw mapStorageError(e);
    }
  }

  private async confirmPurchaseInternal(purchaseId: string): Promise<PurchaseEntity> {
    const purchase = await this.db.purchases.get(purchaseId);
    if (!purchase) throw new Error('Compra no encontrada.');
    if (purchase.status === 'confirmed') throw new Error('Esta compra ya fue confirmada.');
    if (purchase.status === 'cancelled') throw new Error('No se puede confirmar una compra cancelada.');

    const items = await this.db.purchaseItems.where('purchaseId').equals(purchaseId).toArray();
    const now = nowIso();

    for (const item of items) {
      // 1. Update Stock through traceable StockMovement
      await this.applyStockMovementInternal({
        productId: item.productId,
        type: 'purchase_in',
        quantityDelta: item.quantityInProductUnit,
        reason: `Entrada por compra #${purchaseId.slice(0, 8)}`,
        sourceType: 'purchase',
        sourceId: purchaseId,
        movedAt: purchase.purchasedAt,
      });

      // 2. Record purchase price history & update historical/replacement cost
      await this.db.purchasePrices.add({
        id: newId(),
        productId: item.productId,
        storeId: purchase.storeId,
        supplierId: purchase.supplierId,
        currency: purchase.currency,
        appliedRateToCup: purchase.appliedRateToCup,
        presentation: item.presentation,
        quantity: item.quantity,
        unitsPerPackage: item.unitsPerPackage,
        itemUnit: item.itemUnit,
        netContentPerItem: item.netContentPerItem,
        totalPrice: item.totalPrice,
        unitCostUsd: item.computedUnitCostUsd,
        unitCostCup: item.computedUnitCostCup,
        observedAt: purchase.purchasedAt,
        notes: `Compra confirmada #${purchaseId.slice(0, 8)}`,
        createdAt: now,
      });

      await this.db.products.update(item.productId, {
        historicalCostUsd: item.computedUnitCostUsd,
        updatedAt: now,
      });
      await this.refreshProductReplacementCost(item.productId);
    }

    if (purchase.deductFromCash) {
      await this.applyCashMovementInternal({
        currency: purchase.currency,
        type: 'out',
        amount: d(purchase.total).neg().toString(),
        description: `Pago de compra #${purchaseId.slice(0, 8)}`,
        sourceType: 'purchase',
        sourceId: purchaseId,
        movedAt: purchase.purchasedAt,
      });
    }

    const updated: PurchaseEntity = {
      ...purchase,
      status: 'confirmed',
      confirmedAt: now,
      updatedAt: now,
    };
    await this.db.purchases.put(updated);
    await this.addAudit('purchase', purchaseId, 'confirm', `Compra confirmada por ${purchase.total} ${purchase.currency}`);
    return updated;
  }

  // ---------------- COMPETITORS ----------------
  async listCompetitors(): Promise<CompetitorEntity[]> {
    return this.db.competitors.orderBy('name').toArray();
  }

  async saveCompetitor(input: { id?: string; name: string; location?: string; notes?: string }): Promise<CompetitorEntity> {
    if (!input.name.trim()) throw new Error('El nombre del competidor es obligatorio.');
    const now = nowIso();
    const entity: CompetitorEntity = {
      id: input.id || newId(),
      name: input.name.trim(),
      location: input.location?.trim(),
      notes: input.notes?.trim(),
      createdAt: now,
      updatedAt: now,
    };
    await this.db.competitors.put(entity);
    return entity;
  }

  async listCompetitorPrices(): Promise<CompetitorPriceEntity[]> {
    return this.db.competitorPrices.orderBy('observedAt').reverse().toArray();
  }

  async addCompetitorPrice(input: {
    competitorId: string;
    productId?: string;
    comboId?: string;
    currency: CurrencyCode;
    price: string;
    quantity: string;
    unit: UnitCode;
    observedAt: string;
    notes?: string;
  }): Promise<CompetitorPriceEntity> {
    if (!input.productId && !input.comboId) {
      throw new Error('Selecciona un producto o combo de referencia.');
    }
    if (d(input.price).lte(0) || d(input.quantity).lte(0)) {
      throw new Error('Precio y cantidad deben ser mayores que cero.');
    }
    const entity: CompetitorPriceEntity = {
      id: newId(),
      competitorId: input.competitorId,
      productId: input.productId,
      comboId: input.comboId,
      currency: input.currency,
      price: normalizeDecimalString(input.price, 2),
      quantity: normalizeDecimalString(input.quantity, 4),
      unit: input.unit,
      observedAt: input.observedAt || nowIso(),
      notes: input.notes?.trim(),
      createdAt: nowIso(),
    };
    await this.db.competitorPrices.add(entity);
    return entity;
  }

  async deleteCompetitorPrice(id: string): Promise<void> {
    await this.db.competitorPrices.delete(id);
  }

  // ---------------- COMBOS ----------------
  async listCombos(includeArchived = false): Promise<{ combos: ComboEntity[]; items: ComboItemEntity[] }> {
    const [allCombos, items] = await Promise.all([
      this.db.combos.orderBy('createdAt').reverse().toArray(),
      this.db.comboItems.toArray(),
    ]);
    return {
      combos: includeArchived ? allCombos : allCombos.filter((c) => !c.archived),
      items,
    };
  }

  async saveCombo(input: {
    id?: string;
    name: string;
    description?: string;
    targetProfitPct: string;
    isManualPrice: boolean;
    manualPriceCurrency?: CurrencyCode;
    manualPriceAmount?: string;
    items: Array<{ productId: string; quantity: string; unit: UnitCode }>;
  }): Promise<ComboEntity> {
    if (!input.name.trim()) throw new Error('El nombre del combo es obligatorio.');
    if (input.items.length === 0) throw new Error('Un combo debe incluir al menos un producto.');

    try {
      return await this.db.transaction(
        'rw',
        [this.db.combos, this.db.comboItems, this.db.products, this.db.settings, this.db.exchangeRates, this.db.auditLogs],
        async () => {
          const settings = await this.getSettings();
          const rates = await this.getActiveRates();
          const now = nowIso();
          const comboId = input.id || newId();
          const existing = input.id ? await this.db.combos.get(input.id) : undefined;

          let totalCostUsd = new Decimal(0);
          const cleanItems: ComboItemEntity[] = [];

          for (const it of input.items) {
            const prod = await this.db.products.get(it.productId);
            if (!prod) throw new Error('Uno de los productos del combo no existe.');
            const qtyInProdUnit = convertQuantity(it.quantity, it.unit, prod.unit);
            totalCostUsd = totalCostUsd.plus(qtyInProdUnit.times(d(prod.replacementCostUsd)));
            cleanItems.push({
              id: newId(),
              comboId,
              productId: it.productId,
              quantity: normalizeDecimalString(it.quantity, 4),
              unit: it.unit,
            });
          }

          const totalCostCup = convertCurrency(totalCostUsd, 'USD', 'CUP', rates);
          const manualPrice =
            input.isManualPrice && input.manualPriceAmount && input.manualPriceCurrency
              ? { currency: input.manualPriceCurrency, amount: input.manualPriceAmount }
              : null;

          const pricing = computeFourCurrencyPrices({
            costUsd: totalCostUsd,
            targetProfitPct: input.targetProfitPct,
            mode: settings.profitMode,
            minProfitPct: settings.minComboProfitPct,
            rates,
            cupUsdSurcharge: settings.cupUsdSurcharge,
            roundingRules: settings.roundingRules,
            manualPrice,
          });

          const combo: ComboEntity = {
            id: comboId,
            name: input.name.trim(),
            description: input.description?.trim(),
            targetProfitPct: normalizeDecimalString(input.targetProfitPct, 2),
            isManualPrice: input.isManualPrice,
            manualPriceCurrency: input.isManualPrice ? input.manualPriceCurrency : undefined,
            manualPriceAmount:
              input.isManualPrice && input.manualPriceAmount
                ? normalizeDecimalString(input.manualPriceAmount, 2)
                : undefined,
            costUsd: normalizeDecimalString(totalCostUsd, 6),
            costCup: normalizeDecimalString(totalCostCup, 2),
            priceCup: normalizeDecimalString(pricing.roundedPrices.CUP, 2),
            priceUsd: normalizeDecimalString(pricing.roundedPrices.USD, 2),
            priceEur: normalizeDecimalString(pricing.roundedPrices.EUR, 2),
            priceUsdt: normalizeDecimalString(pricing.roundedPrices.USDT, 2),
            archived: existing?.archived ?? false,
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          };

          await this.db.combos.put(combo);
          await this.db.comboItems.where('comboId').equals(comboId).delete();
          await this.db.comboItems.bulkAdd(cleanItems);
          await this.addAudit('combo', comboId, existing ? 'update' : 'create', `Combo: ${combo.name}`);
          return combo;
        }
      );
    } catch (e) {
      throw mapStorageError(e);
    }
  }

  async duplicateCombo(comboId: string): Promise<ComboEntity> {
    const combo = await this.db.combos.get(comboId);
    if (!combo) throw new Error('Combo no encontrado.');
    const items = await this.db.comboItems.where('comboId').equals(comboId).toArray();
    return this.saveCombo({
      name: `${combo.name} (Copia)`,
      description: combo.description,
      targetProfitPct: combo.targetProfitPct,
      isManualPrice: combo.isManualPrice,
      manualPriceCurrency: combo.manualPriceCurrency,
      manualPriceAmount: combo.manualPriceAmount,
      items: items.map((i) => ({ productId: i.productId, quantity: i.quantity, unit: i.unit })),
    });
  }

  async archiveCombo(comboId: string, archived = true): Promise<void> {
    await this.db.combos.update(comboId, { archived, updatedAt: nowIso() });
  }

  // ---------------- INVENTORY (LEDGER-BASED) ----------------
  async listStocks(): Promise<StockEntity[]> {
    return this.db.stocks.toArray();
  }

  async listStockMovements(productId?: string): Promise<StockMovementEntity[]> {
    if (productId) {
      const list = await this.db.stockMovements.where('productId').equals(productId).toArray();
      return list.sort((a, b) => Date.parse(b.movedAt) - Date.parse(a.movedAt));
    }
    return this.db.stockMovements.orderBy('movedAt').reverse().toArray();
  }

  async registerManualStockMovement(input: {
    productId: string;
    type: StockMovementType;
    quantity: string;
    reason: string;
    expiryDate?: string;
  }): Promise<StockMovementEntity> {
    const qty = d(input.quantity);
    if (qty.lte(0)) throw new Error('La cantidad del movimiento debe ser mayor que cero.');
    if (!input.reason.trim()) throw new Error('Especifica el motivo del movimiento de inventario.');

    const isNegative =
      input.type === 'sale_out' || input.type === 'adjustment_out' || input.type === 'shrinkage';
    const delta = isNegative ? qty.neg() : qty;

    try {
      return await this.db.transaction('rw', [this.db.stocks, this.db.stockMovements, this.db.auditLogs], async () => {
        return this.applyStockMovementInternal({
          productId: input.productId,
          type: input.type,
          quantityDelta: delta.toString(),
          reason: input.reason.trim(),
          sourceType: 'manual',
          expiryDate: input.expiryDate,
          movedAt: nowIso(),
        });
      });
    } catch (e) {
      throw mapStorageError(e);
    }
  }

  async verifyStockIntegrity(productId: string): Promise<{
    materialized: string;
    ledgerSum: string;
    consistent: boolean;
  }> {
    const stock = await this.db.stocks.where('productId').equals(productId).first();
    const movements = await this.db.stockMovements.where('productId').equals(productId).toArray();
    const sum = movements.reduce((acc, m) => acc.plus(d(m.quantityDelta)), new Decimal(0));
    const mat = d(stock?.quantityOnHand ?? 0);
    return {
      materialized: normalizeDecimalString(mat, 4),
      ledgerSum: normalizeDecimalString(sum, 4),
      consistent: mat.minus(sum).abs().lte('0.0001'),
    };
  }

  private async applyStockMovementInternal(input: {
    productId: string;
    type: StockMovementType;
    quantityDelta: string;
    reason: string;
    sourceType?: 'purchase' | 'order' | 'manual';
    sourceId?: string;
    expiryDate?: string;
    movedAt: string;
  }): Promise<StockMovementEntity> {
    const now = nowIso();
    let stock = await this.db.stocks.where('productId').equals(input.productId).first();
    if (!stock) {
      stock = {
        id: newId(),
        productId: input.productId,
        quantityOnHand: '0',
        minStock: '0',
        updatedAt: now,
      };
      await this.db.stocks.add(stock);
    }

    const nextBalance = d(stock.quantityOnHand).plus(d(input.quantityDelta));
    if (nextBalance.lt(0)) {
      const prod = await this.db.products.get(input.productId);
      throw new Error(
        `Stock insuficiente para "${prod?.name ?? input.productId}". Disponible: ${stock.quantityOnHand}.`
      );
    }

    const nextExpiry =
      input.expiryDate && (!stock.nearestExpiryDate || input.expiryDate < stock.nearestExpiryDate)
        ? input.expiryDate
        : stock.nearestExpiryDate;

    await this.db.stocks.update(stock.id, {
      quantityOnHand: normalizeDecimalString(nextBalance, 4),
      nearestExpiryDate: nextExpiry,
      updatedAt: now,
    });

    const movement: StockMovementEntity = {
      id: newId(),
      productId: input.productId,
      type: input.type,
      quantityDelta: normalizeDecimalString(input.quantityDelta, 4),
      balanceAfter: normalizeDecimalString(nextBalance, 4),
      reason: input.reason,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      expiryDate: input.expiryDate,
      movedAt: input.movedAt,
      createdAt: now,
    };
    await this.db.stockMovements.add(movement);
    return movement;
  }

  // ---------------- CUSTOMERS & DELIVERY ZONES ----------------
  async listCustomers(): Promise<CustomerEntity[]> {
    return this.db.customers.orderBy('name').toArray();
  }

  async saveCustomer(input: Partial<CustomerEntity> & { name: string }): Promise<CustomerEntity> {
    if (!input.name.trim()) throw new Error('El nombre del cliente es obligatorio.');
    const now = nowIso();
    const entity: CustomerEntity = {
      id: input.id || newId(),
      name: input.name.trim(),
      phone: input.phone?.trim(),
      email: input.email?.trim(),
      address: input.address?.trim(),
      notes: input.notes?.trim(),
      createdAt: input.createdAt || now,
      updatedAt: now,
    };
    await this.db.customers.put(entity);
    return entity;
  }

  async listDeliveryZones(): Promise<DeliveryZoneEntity[]> {
    return this.db.deliveryZones.orderBy('name').toArray();
  }

  async saveDeliveryZone(input: Partial<DeliveryZoneEntity> & { name: string; costCup: string }): Promise<DeliveryZoneEntity> {
    if (!input.name.trim()) throw new Error('El nombre de la zona es obligatorio.');
    if (d(input.costCup).lt(0)) throw new Error('El costo de entrega no puede ser negativo.');
    const now = nowIso();
    const entity: DeliveryZoneEntity = {
      id: input.id || newId(),
      name: input.name.trim(),
      costCup: normalizeDecimalString(input.costCup, 2),
      estimatedTime: input.estimatedTime?.trim(),
      notes: input.notes?.trim(),
      createdAt: input.createdAt || now,
      updatedAt: now,
    };
    await this.db.deliveryZones.put(entity);
    return entity;
  }

  // ---------------- ORDERS & PAYMENTS ----------------
  async listOrders(): Promise<{ orders: OrderEntity[]; items: OrderItemEntity[]; payments: PaymentEntity[] }> {
    const [orders, items, payments] = await Promise.all([
      this.db.orders.orderBy('orderedAt').reverse().toArray(),
      this.db.orderItems.toArray(),
      this.db.payments.orderBy('paidAt').reverse().toArray(),
    ]);
    return { orders, items, payments };
  }

  async createOrder(input: {
    customerId: string;
    currency: CurrencyCode;
    deliveryZoneId?: string;
    discountCup: string;
    status: 'quote' | 'confirmed';
    orderedAt?: string;
    notes?: string;
    items: Array<{
      itemType: 'product' | 'combo';
      productId?: string;
      comboId?: string;
      quantity: string;
    }>;
  }): Promise<OrderEntity> {
    if (!input.customerId) throw new Error('Selecciona un cliente.');
    if (input.items.length === 0) throw new Error('Agrega al menos un producto o combo al pedido.');

    try {
      return await this.db.transaction(
        'rw',
        [
          this.db.orders,
          this.db.orderItems,
          this.db.products,
          this.db.combos,
          this.db.comboItems,
          this.db.deliveryZones,
          this.db.stocks,
          this.db.stockMovements,
          this.db.settings,
          this.db.exchangeRates,
          this.db.auditLogs,
        ],
        async () => {
          const now = nowIso();
          const orderedAt = input.orderedAt || now;
          const settings = await this.getSettings();
          const rates = await this.getActiveRates(orderedAt);
          const orderId = newId();
          const orderCount = await this.db.orders.count();
          const orderNumber = `PED-${String(orderCount + 1).padStart(4, '0')}`;

          let deliveryCostCup = new Decimal(0);
          if (input.deliveryZoneId) {
            const zone = await this.db.deliveryZones.get(input.deliveryZoneId);
            if (zone) deliveryCostCup = d(zone.costCup);
          }

          let subtotalCup = new Decimal(0);
          const preparedItems: OrderItemEntity[] = [];

          for (const line of input.items) {
            const qty = d(line.quantity);
            if (qty.lte(0)) throw new Error('La cantidad debe ser mayor que cero.');

            if (line.itemType === 'product' && line.productId) {
              const prod = await this.db.products.get(line.productId);
              if (!prod) throw new Error('Producto no encontrado.');
              const unitPriceCup = d(prod.priceCup);
              const unitCostCup = convertCurrency(prod.replacementCostUsd, 'USD', 'CUP', rates);
              const lineSub = qty.times(unitPriceCup);
              subtotalCup = subtotalCup.plus(lineSub);

              preparedItems.push({
                id: newId(),
                orderId,
                itemType: 'product',
                productId: prod.id,
                nameSnapshot: prod.name,
                unitSnapshot: prod.unit,
                quantity: normalizeDecimalString(qty, 4),
                unitPriceCupSnapshot: normalizeDecimalString(unitPriceCup, 2),
                unitCostCupSnapshot: normalizeDecimalString(unitCostCup, 2),
                subtotalCupSnapshot: normalizeDecimalString(lineSub, 2),
              });
            } else if (line.itemType === 'combo' && line.comboId) {
              const combo = await this.db.combos.get(line.comboId);
              if (!combo) throw new Error('Combo no encontrado.');
              const unitPriceCup = d(combo.priceCup);
              const unitCostCup = d(combo.costCup);
              const lineSub = qty.times(unitPriceCup);
              subtotalCup = subtotalCup.plus(lineSub);

              preparedItems.push({
                id: newId(),
                orderId,
                itemType: 'combo',
                comboId: combo.id,
                nameSnapshot: combo.name,
                unitSnapshot: 'unit',
                quantity: normalizeDecimalString(qty, 4),
                unitPriceCupSnapshot: normalizeDecimalString(unitPriceCup, 2),
                unitCostCupSnapshot: normalizeDecimalString(unitCostCup, 2),
                subtotalCupSnapshot: normalizeDecimalString(lineSub, 2),
              });
            } else {
              throw new Error('Ítem de pedido inválido.');
            }
          }

          const discountCup = d(input.discountCup || 0);
          const profitSummary = computeHistoricalOrderProfit(
            preparedItems.map((i) => ({
              quantity: i.quantity,
              unitPriceCupSnapshot: i.unitPriceCupSnapshot,
              unitCostCupSnapshot: i.unitCostCupSnapshot,
            })),
            discountCup
          );

          const totalCup = Decimal.max(0, subtotalCup.minus(discountCup)).plus(deliveryCostCup);
          const effectiveRate =
            input.currency === 'USD'
              ? rates.USD.plus(d(settings.cupUsdSurcharge))
              : rates[input.currency];
          const totalInOrderCurrency =
            input.currency === 'CUP'
              ? totalCup
              : input.currency === 'USD'
                ? totalCup.div(effectiveRate)
                : convertCurrency(totalCup, 'CUP', input.currency, rates);

          const order: OrderEntity = {
            id: orderId,
            orderNumber,
            customerId: input.customerId,
            status: 'quote',
            currency: input.currency,
            appliedRateToCup: normalizeDecimalString(rates[input.currency], 6),
            cupUsdSurchargeSnapshot: settings.cupUsdSurcharge,
            deliveryZoneId: input.deliveryZoneId || undefined,
            deliveryCostCup: normalizeDecimalString(deliveryCostCup, 2),
            discountCup: normalizeDecimalString(discountCup, 2),
            subtotalCup: normalizeDecimalString(subtotalCup, 2),
            totalCup: normalizeDecimalString(totalCup, 2),
            totalInOrderCurrency: normalizeDecimalString(totalInOrderCurrency, 2),
            paidCup: '0',
            historicalCostCupSnapshot: normalizeDecimalString(profitSummary.historicalCostCup, 2),
            profitCupSnapshot: normalizeDecimalString(profitSummary.grossProfitCup, 2),
            isDelivered: false,
            orderedAt,
            notes: input.notes?.trim() || undefined,
            createdAt: now,
            updatedAt: now,
          };

          await this.db.orders.add(order);
          await this.db.orderItems.bulkAdd(preparedItems);

          if (input.status === 'confirmed') {
            return await this.confirmOrderInternal(orderId);
          }

          return order;
        }
      );
    } catch (e) {
      throw mapStorageError(e);
    }
  }

  async updateOrderStatus(orderId: string, nextStatus: OrderStatus): Promise<OrderEntity> {
    try {
      return await this.db.transaction(
        'rw',
        [this.db.orders, this.db.orderItems, this.db.comboItems, this.db.products, this.db.stocks, this.db.stockMovements, this.db.auditLogs],
        async () => {
          const order = await this.db.orders.get(orderId);
          if (!order) throw new Error('Pedido no encontrado.');

          if (order.status === 'quote' && nextStatus === 'confirmed') {
            return this.confirmOrderInternal(orderId);
          }

          if (nextStatus === 'cancelled' && order.status !== 'quote' && order.status !== 'cancelled') {
            // Return stock if confirmed order is cancelled
            await this.deductOrRestoreOrderStock(order, 'return_in', `Devolución por cancelación ${order.orderNumber}`);
          }

          const now = nowIso();
          const updated: OrderEntity = {
            ...order,
            status: nextStatus,
            isDelivered: nextStatus === 'delivered' ? true : order.isDelivered,
            deliveredAt: nextStatus === 'delivered' ? now : order.deliveredAt,
            updatedAt: now,
          };
          await this.db.orders.put(updated);
          await this.addAudit('order', orderId, 'status', `Estado cambiado a ${nextStatus}`);
          return updated;
        }
      );
    } catch (e) {
      throw mapStorageError(e);
    }
  }

  private async confirmOrderInternal(orderId: string): Promise<OrderEntity> {
    const order = await this.db.orders.get(orderId);
    if (!order) throw new Error('Pedido no encontrado.');
    if (order.status !== 'quote') throw new Error('Solo se pueden confirmar cotizaciones.');

    await this.deductOrRestoreOrderStock(order, 'sale_out', `Salida por pedido confirmado ${order.orderNumber}`);

    const now = nowIso();
    const updated: OrderEntity = {
      ...order,
      status: 'confirmed',
      confirmedAt: now,
      updatedAt: now,
    };
    await this.db.orders.put(updated);
    await this.addAudit('order', orderId, 'confirm', `Pedido ${order.orderNumber} confirmado (precios congelados)`);
    return updated;
  }

  private async deductOrRestoreOrderStock(
    order: OrderEntity,
    movementType: 'sale_out' | 'return_in',
    reason: string
  ): Promise<void> {
    const items = await this.db.orderItems.where('orderId').equals(order.id).toArray();
    const sign = movementType === 'sale_out' ? -1 : 1;

    for (const item of items) {
      if (item.itemType === 'product' && item.productId) {
        const delta = d(item.quantity).times(sign);
        await this.applyStockMovementInternal({
          productId: item.productId,
          type: movementType,
          quantityDelta: delta.toString(),
          reason,
          sourceType: 'order',
          sourceId: order.id,
          movedAt: nowIso(),
        });
      } else if (item.itemType === 'combo' && item.comboId) {
        const comboItems = await this.db.comboItems.where('comboId').equals(item.comboId).toArray();
        for (const ci of comboItems) {
          const prod = await this.db.products.get(ci.productId);
          if (!prod) continue;
          const ciQtyInProdUnit = convertQuantity(ci.quantity, ci.unit, prod.unit);
          const totalDelta = ciQtyInProdUnit.times(d(item.quantity)).times(sign);
          await this.applyStockMovementInternal({
            productId: prod.id,
            type: movementType,
            quantityDelta: totalDelta.toString(),
            reason: `${reason} (Combo: ${item.nameSnapshot})`,
            sourceType: 'order',
            sourceId: order.id,
            movedAt: nowIso(),
          });
        }
      }
    }
  }

  async registerOrderPayment(input: {
    orderId: string;
    currency: CurrencyCode;
    amount: string;
    method: string;
    paidAt?: string;
    notes?: string;
  }): Promise<PaymentEntity> {
    const amt = d(input.amount);
    if (amt.lte(0)) throw new Error('El monto del pago debe ser mayor que cero.');

    try {
      return await this.db.transaction(
        'rw',
        [this.db.orders, this.db.payments, this.db.cashRegisters, this.db.cashMovements, this.db.exchangeRates, this.db.auditLogs],
        async () => {
          const order = await this.db.orders.get(input.orderId);
          if (!order) throw new Error('Pedido no encontrado.');
          if (order.status === 'cancelled') throw new Error('No se pueden registrar pagos en pedidos cancelados.');

          const paidAt = input.paidAt || nowIso();
          const rates = await this.getActiveRates(paidAt);
          const amountCup = convertCurrency(amt, input.currency, 'CUP', rates);
          const nextPaidCup = d(order.paidCup).plus(amountCup);

          const payment: PaymentEntity = {
            id: newId(),
            customerId: order.customerId,
            orderId: order.id,
            currency: input.currency,
            amount: normalizeDecimalString(amt, 2),
            appliedRateToCup: normalizeDecimalString(rates[input.currency], 6),
            amountCup: normalizeDecimalString(amountCup, 2),
            method: input.method || 'Efectivo',
            paidAt,
            notes: input.notes?.trim(),
            createdAt: nowIso(),
          };

          await this.db.payments.add(payment);
          await this.db.orders.update(order.id, {
            paidCup: normalizeDecimalString(nextPaidCup, 2),
            updatedAt: nowIso(),
          });

          await this.applyCashMovementInternal({
            currency: input.currency,
            type: 'in',
            amount: normalizeDecimalString(amt, 2),
            description: `Cobro pedido ${order.orderNumber} (${input.method})`,
            sourceType: 'order_payment',
            sourceId: payment.id,
            movedAt: paidAt,
          });

          await this.addAudit('payment', payment.id, 'create', `Pago ${payment.amount} ${payment.currency} en ${order.orderNumber}`);
          return payment;
        }
      );
    } catch (e) {
      throw mapStorageError(e);
    }
  }

  // ---------------- FINANCE & CASH REGISTERS ----------------
  async listFinanceData() {
    const [expenses, registers, movements] = await Promise.all([
      this.db.expenses.orderBy('spentAt').reverse().toArray(),
      this.db.cashRegisters.toArray(),
      this.db.cashMovements.orderBy('movedAt').reverse().toArray(),
    ]);
    return { expenses, registers, movements };
  }

  async registerExpense(input: {
    category: string;
    description: string;
    currency: CurrencyCode;
    amount: string;
    deductFromCash: boolean;
    spentAt?: string;
  }): Promise<ExpenseEntity> {
    const amt = d(input.amount);
    if (amt.lte(0)) throw new Error('El monto del gasto debe ser mayor que cero.');
    if (!input.description.trim()) throw new Error('La descripción del gasto es obligatoria.');

    return this.db.transaction(
      'rw',
      [this.db.expenses, this.db.cashRegisters, this.db.cashMovements, this.db.exchangeRates, this.db.auditLogs],
      async () => {
        const spentAt = input.spentAt || nowIso();
        const rates = await this.getActiveRates(spentAt);
        const amountCup = convertCurrency(amt, input.currency, 'CUP', rates);

        const expense: ExpenseEntity = {
          id: newId(),
          category: input.category.trim() || 'Operativo',
          description: input.description.trim(),
          currency: input.currency,
          amount: normalizeDecimalString(amt, 2),
          appliedRateToCup: normalizeDecimalString(rates[input.currency], 6),
          amountCup: normalizeDecimalString(amountCup, 2),
          deductFromCash: input.deductFromCash,
          spentAt,
          createdAt: nowIso(),
        };

        await this.db.expenses.add(expense);

        if (input.deductFromCash) {
          await this.applyCashMovementInternal({
            currency: input.currency,
            type: 'out',
            amount: amt.neg().toString(),
            description: `Gasto: ${expense.description}`,
            sourceType: 'expense',
            sourceId: expense.id,
            movedAt: spentAt,
          });
        }

        await this.addAudit('expense', expense.id, 'create', `Gasto ${expense.amount} ${expense.currency}`);
        return expense;
      }
    );
  }

  async registerCashAdjustment(input: {
    currency: CurrencyCode;
    type: 'in' | 'out';
    amount: string;
    description: string;
  }): Promise<CashMovementEntity> {
    const amt = d(input.amount);
    if (amt.lte(0)) throw new Error('El monto debe ser mayor que cero.');
    if (!input.description.trim()) throw new Error('Describe el movimiento de caja.');

    return this.db.transaction('rw', [this.db.cashRegisters, this.db.cashMovements], async () => {
      return this.applyCashMovementInternal({
        currency: input.currency,
        type: input.type,
        amount: (input.type === 'out' ? amt.neg() : amt).toString(),
        description: input.description.trim(),
        sourceType: 'manual',
        movedAt: nowIso(),
      });
    });
  }

  async registerCurrencyConversion(input: {
    fromCurrency: CurrencyCode;
    fromAmount: string;
    toCurrency: CurrencyCode;
    toAmountReceived: string;
    description?: string;
  }) {
    if (input.fromCurrency === input.toCurrency) {
      throw new Error('Las monedas de origen y destino deben ser distintas.');
    }
    const fromAmt = d(input.fromAmount);
    const toAmt = d(input.toAmountReceived);
    if (fromAmt.lte(0) || toAmt.lte(0)) {
      throw new Error('Los montos de conversión deben ser mayores que cero.');
    }

    return this.db.transaction(
      'rw',
      [this.db.cashRegisters, this.db.cashMovements, this.db.exchangeRates, this.db.auditLogs],
      async () => {
        const now = nowIso();
        const activeRates = await this.getActiveRates(now);
        const fx = computeFxConversionGainLoss({
          fromCurrency: input.fromCurrency,
          fromAmount: fromAmt,
          toCurrency: input.toCurrency,
          toAmountReceived: toAmt,
          activeRates,
        });

        const fxId = newId();
        const note = input.description?.trim()
          ? `${input.description.trim()} (${fromAmt.toFixed(2)} ${input.fromCurrency} → ${toAmt.toFixed(2)} ${input.toCurrency})`
          : `Cambio ${fromAmt.toFixed(2)} ${input.fromCurrency} → ${toAmt.toFixed(2)} ${input.toCurrency}`;

        await this.applyCashMovementInternal({
          currency: input.fromCurrency,
          type: 'fx_out',
          amount: fromAmt.neg().toString(),
          description: note,
          sourceType: 'fx_conversion',
          sourceId: fxId,
          movedAt: now,
        });

        await this.applyCashMovementInternal({
          currency: input.toCurrency,
          type: 'fx_in',
          amount: toAmt.toString(),
          description: note,
          sourceType: 'fx_conversion',
          sourceId: fxId,
          fxGainLossCup: normalizeDecimalString(fx.fxGainLossCup, 2),
          movedAt: now,
        });

        await this.addAudit('fx_conversion', fxId, 'create', note);
        return fx;
      }
    );
  }

  private async applyCashMovementInternal(input: {
    currency: CurrencyCode;
    type: CashMovementEntity['type'];
    amount: string;
    description: string;
    sourceType?: CashMovementEntity['sourceType'];
    sourceId?: string;
    fxGainLossCup?: string;
    movedAt: string;
  }): Promise<CashMovementEntity> {
    const now = nowIso();
    let reg = await this.db.cashRegisters.get(input.currency);
    if (!reg) {
      reg = { id: input.currency, currency: input.currency, balance: '0', updatedAt: now };
      await this.db.cashRegisters.add(reg);
    }

    const nextBalance = d(reg.balance).plus(d(input.amount));
    await this.db.cashRegisters.update(reg.id, {
      balance: normalizeDecimalString(nextBalance, 2),
      updatedAt: now,
    });

    const movement: CashMovementEntity = {
      id: newId(),
      currency: input.currency,
      type: input.type,
      amount: normalizeDecimalString(input.amount, 2),
      balanceAfter: normalizeDecimalString(nextBalance, 2),
      description: input.description,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      fxGainLossCup: input.fxGainLossCup,
      movedAt: input.movedAt,
      createdAt: now,
    };
    await this.db.cashMovements.add(movement);
    return movement;
  }

  private async addAudit(entityType: string, entityId: string, action: string, summary: string) {
    await this.db.auditLogs.add({
      id: newId(),
      entityType,
      entityId,
      action,
      summary,
      createdAt: nowIso(),
    });
  }
}
