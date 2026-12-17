import Dexie, { Table } from 'dexie';
import { CURRENCIES, DEFAULT_ROUNDING_RULES } from '../business-engine';
import {
  AppSettings,
  AuditLogEntity,
  CashMovementEntity,
  CashRegisterEntity,
  CategoryEntity,
  ComboEntity,
  ComboItemEntity,
  CompetitorEntity,
  CompetitorPriceEntity,
  CustomerEntity,
  DeliveryZoneEntity,
  ExchangeRateEntity,
  ExpenseEntity,
  ImageAssetEntity,
  OrderEntity,
  OrderItemEntity,
  PaymentEntity,
  ProductEntity,
  PurchaseEntity,
  PurchaseItemEntity,
  PurchasePriceEntity,
  StockEntity,
  StockMovementEntity,
  StoreEntity,
  SupplierEntity,
} from './entities';

export const DATABASE_NAME = 'comercia_commercial_db';
export const SCHEMA_VERSION = 1;

export class ComerciaDatabase extends Dexie {
  settings!: Table<AppSettings, 'default'>;
  exchangeRates!: Table<ExchangeRateEntity, string>;
  categories!: Table<CategoryEntity, string>;
  images!: Table<ImageAssetEntity, string>;
  products!: Table<ProductEntity, string>;
  suppliers!: Table<SupplierEntity, string>;
  stores!: Table<StoreEntity, string>;
  purchases!: Table<PurchaseEntity, string>;
  purchaseItems!: Table<PurchaseItemEntity, string>;
  purchasePrices!: Table<PurchasePriceEntity, string>;
  competitors!: Table<CompetitorEntity, string>;
  competitorPrices!: Table<CompetitorPriceEntity, string>;
  combos!: Table<ComboEntity, string>;
  comboItems!: Table<ComboItemEntity, string>;
  stocks!: Table<StockEntity, string>;
  stockMovements!: Table<StockMovementEntity, string>;
  customers!: Table<CustomerEntity, string>;
  deliveryZones!: Table<DeliveryZoneEntity, string>;
  orders!: Table<OrderEntity, string>;
  orderItems!: Table<OrderItemEntity, string>;
  payments!: Table<PaymentEntity, string>;
  expenses!: Table<ExpenseEntity, string>;
  cashRegisters!: Table<CashRegisterEntity, string>;
  cashMovements!: Table<CashMovementEntity, string>;
  auditLogs!: Table<AuditLogEntity, string>;

  constructor(name: string = DATABASE_NAME) {
    super(name);

    this.version(SCHEMA_VERSION).stores({
      settings: 'id',
      exchangeRates: 'id, currency, effectiveAt, [currency+effectiveAt], createdAt',
      categories: 'id, name, createdAt',
      images: 'id, ownerType, ownerId, [ownerType+ownerId], createdAt',
      products: 'id, name, categoryId, unit, isBasicProduct, archived, createdAt, updatedAt',
      suppliers: 'id, name, createdAt',
      stores: 'id, name, supplierId, createdAt',
      purchases: 'id, supplierId, storeId, status, purchasedAt, createdAt',
      purchaseItems: 'id, purchaseId, productId',
      purchasePrices: 'id, productId, storeId, supplierId, observedAt, createdAt',
      competitors: 'id, name, createdAt',
      competitorPrices: 'id, competitorId, productId, comboId, observedAt, createdAt',
      combos: 'id, name, archived, createdAt, updatedAt',
      comboItems: 'id, comboId, productId',
      stocks: 'id, &productId, nearestExpiryDate, updatedAt',
      stockMovements: 'id, productId, type, sourceType, sourceId, movedAt, createdAt',
      customers: 'id, name, phone, createdAt',
      deliveryZones: 'id, name, createdAt',
      orders: 'id, orderNumber, customerId, status, deliveryZoneId, orderedAt, createdAt',
      orderItems: 'id, orderId, itemType, productId, comboId',
      payments: 'id, customerId, orderId, paidAt, createdAt',
      expenses: 'id, category, spentAt, createdAt',
      cashRegisters: 'id, currency',
      cashMovements: 'id, currency, type, movedAt, createdAt',
      auditLogs: 'id, entityType, entityId, createdAt',
    });
  }
}

export interface StorageStatusInfo {
  supported: boolean;
  persisted: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
  usageRatio: number | null;
  lowStorageWarning: boolean;
}

export async function requestPersistentStorageAndCheckQuota(): Promise<StorageStatusInfo> {
  const result: StorageStatusInfo = {
    supported: typeof navigator !== 'undefined' && 'storage' in navigator,
    persisted: false,
    usageBytes: null,
    quotaBytes: null,
    usageRatio: null,
    lowStorageWarning: false,
  };

  if (!result.supported) return result;

  try {
    if (typeof navigator.storage.persisted === 'function') {
      result.persisted = await navigator.storage.persisted();
    }
    if (!result.persisted && typeof navigator.storage.persist === 'function') {
      result.persisted = await navigator.storage.persist();
    }
    if (typeof navigator.storage.estimate === 'function') {
      const estimate = await navigator.storage.estimate();
      result.usageBytes = estimate.usage ?? null;
      result.quotaBytes = estimate.quota ?? null;
      if (estimate.usage !== undefined && estimate.quota && estimate.quota > 0) {
        result.usageRatio = estimate.usage / estimate.quota;
        result.lowStorageWarning = result.usageRatio >= 0.8;
      }
    }
  } catch {
    // Storage API may be restricted in private browsing modes
  }

  return result;
}

export async function initializeDatabaseDefaults(db: ComerciaDatabase): Promise<void> {
  const now = new Date().toISOString();

  await db.transaction(
    'rw',
    [db.settings, db.cashRegisters, db.exchangeRates, db.categories],
    async () => {
      const existingSettings = await db.settings.get('default');
      if (!existingSettings) {
        await db.settings.put({
          id: 'default',
          cupUsdSurcharge: '0',
          defaultProductProfitPct: '25',
          minProductProfitPct: '25',
          defaultComboProfitPct: '28',
          minComboProfitPct: '25',
          profitMode: 'markup',
          minCompetitorSavingsPct: '5',
          competitorMaxAgeDays: 15,
          roundingRules: DEFAULT_ROUNDING_RULES,
          locale: 'es-ES',
          theme: 'light',
          lastBackupAt: null,
          backupReminderDays: 7,
          updatedAt: now,
        });
      }

      const existingRegisters = await db.cashRegisters.count();
      if (existingRegisters === 0) {
        await db.cashRegisters.bulkPut(
          CURRENCIES.map((currency) => ({
            id: currency,
            currency,
            balance: '0',
            updatedAt: now,
          }))
        );
      }

      const existingRates = await db.exchangeRates.count();
      if (existingRates === 0) {
        await db.exchangeRates.bulkAdd([
          {
            id: crypto.randomUUID(),
            currency: 'USD',
            rateToCup: '320',
            effectiveAt: now,
            notes: 'Tasa inicial de referencia (editable en Tasas)',
            createdAt: now,
          },
          {
            id: crypto.randomUUID(),
            currency: 'EUR',
            rateToCup: '340',
            effectiveAt: now,
            notes: 'Tasa inicial de referencia (editable en Tasas)',
            createdAt: now,
          },
          {
            id: crypto.randomUUID(),
            currency: 'USDT',
            rateToCup: '325',
            effectiveAt: now,
            notes: 'Tasa inicial de referencia (editable en Tasas)',
            createdAt: now,
          },
        ]);
      }

      const existingCategories = await db.categories.count();
      if (existingCategories === 0) {
        await db.categories.bulkAdd([
          {
            id: crypto.randomUUID(),
            name: 'General',
            description: 'Categoría general de productos',
            createdAt: now,
            updatedAt: now,
          },
          {
            id: crypto.randomUUID(),
            name: 'Productos Básicos',
            description: 'Artículos esenciales de alta rotación',
            createdAt: now,
            updatedAt: now,
          },
        ]);
      }
    }
  );
}

export function mapStorageError(err: unknown): Error {
  if (err instanceof Error) {
    if (err.name === 'QuotaExceededError') {
      return new Error(
        'Almacenamiento local lleno: el navegador alcanzó su cuota. Exporta un respaldo ZIP y libera espacio eliminando imágenes antiguas.'
      );
    }
    if (err.name === 'DatabaseClosedError' || err.name === 'OpenFailedError') {
      return new Error(
        'No se pudo acceder a IndexedDB. Verifica si el navegador está en modo privado restrictivo o si otra pestaña bloquea la base de datos.'
      );
    }
    return err;
  }
  return new Error('Error desconocido al persistir datos localmente.');
}
