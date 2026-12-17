import { CurrencyCode, CurrencyRoundingMap, ProfitCalculationMode, UnitCode } from '../business-engine';

export interface AppSettings {
  id: 'default';
  cupUsdSurcharge: string;
  defaultProductProfitPct: string;
  minProductProfitPct: string;
  defaultComboProfitPct: string;
  minComboProfitPct: string;
  profitMode: ProfitCalculationMode;
  minCompetitorSavingsPct: string;
  competitorMaxAgeDays: number;
  roundingRules: CurrencyRoundingMap;
  locale: 'es-ES' | 'en-US';
  theme: 'light' | 'dark';
  lastBackupAt: string | null;
  backupReminderDays: number;
  updatedAt: string;
}

export interface ExchangeRateEntity {
  id: string;
  currency: Exclude<CurrencyCode, 'CUP'>;
  rateToCup: string;
  effectiveAt: string;
  notes?: string;
  createdAt: string;
}

export interface CategoryEntity {
  id: string;
  name: string;
  description?: string;
  imageId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ImageAssetEntity {
  id: string;
  ownerType: 'product' | 'category';
  ownerId: string;
  mimeType: string;
  blob: Blob;
  sizeBytes: number;
  width: number;
  height: number;
  createdAt: string;
}

export type CostBaseStrategy = 'latest' | 'cheapest' | 'manual';

export interface ProductEntity {
  id: string;
  name: string;
  sku?: string;
  categoryId: string;
  unit: UnitCode;
  isBasicProduct: boolean;
  costStrategy: CostBaseStrategy;
  manualCostUsd: string;
  historicalCostUsd: string;
  replacementCostUsd: string;
  targetProfitPct: string;
  isManualPrice: boolean;
  manualPriceCurrency?: CurrencyCode;
  manualPriceAmount?: string;
  priceCup: string;
  priceUsd: string;
  priceEur: string;
  priceUsdt: string;
  minStock: string;
  imageId?: string;
  archived: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierEntity {
  id: string;
  name: string;
  contactName?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoreEntity {
  id: string;
  name: string;
  location?: string;
  supplierId?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type PurchaseStatus = 'draft' | 'confirmed' | 'cancelled';

export interface PurchaseEntity {
  id: string;
  supplierId?: string;
  storeId?: string;
  currency: CurrencyCode;
  appliedRateToCup: string;
  extraExpenses: string;
  subtotal: string;
  total: string;
  totalCup: string;
  totalUsd: string;
  status: PurchaseStatus;
  deductFromCash: boolean;
  purchasedAt: string;
  confirmedAt?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseItemEntity {
  id: string;
  purchaseId: string;
  productId: string;
  presentation: 'unit' | 'package';
  quantity: string;
  unitsPerPackage: string;
  itemUnit: UnitCode;
  netContentPerItem: string;
  totalPrice: string;
  computedUnitCostUsd: string;
  computedUnitCostCup: string;
  quantityInProductUnit: string;
}

export interface PurchasePriceEntity {
  id: string;
  productId: string;
  storeId?: string;
  supplierId?: string;
  currency: CurrencyCode;
  appliedRateToCup: string;
  presentation: 'unit' | 'package';
  quantity: string;
  unitsPerPackage: string;
  itemUnit: UnitCode;
  netContentPerItem: string;
  totalPrice: string;
  unitCostUsd: string;
  unitCostCup: string;
  observedAt: string;
  notes?: string;
  createdAt: string;
}

export interface CompetitorEntity {
  id: string;
  name: string;
  location?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CompetitorPriceEntity {
  id: string;
  competitorId: string;
  productId?: string;
  comboId?: string;
  currency: CurrencyCode;
  price: string;
  quantity: string;
  unit: UnitCode;
  observedAt: string;
  notes?: string;
  createdAt: string;
}

export interface ComboEntity {
  id: string;
  name: string;
  description?: string;
  targetProfitPct: string;
  isManualPrice: boolean;
  manualPriceCurrency?: CurrencyCode;
  manualPriceAmount?: string;
  costUsd: string;
  costCup: string;
  priceCup: string;
  priceUsd: string;
  priceEur: string;
  priceUsdt: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ComboItemEntity {
  id: string;
  comboId: string;
  productId: string;
  quantity: string;
  unit: UnitCode;
}

export interface StockEntity {
  id: string;
  productId: string;
  quantityOnHand: string;
  minStock: string;
  nearestExpiryDate?: string;
  updatedAt: string;
}

export type StockMovementType =
  | 'purchase_in'
  | 'sale_out'
  | 'adjustment_in'
  | 'adjustment_out'
  | 'shrinkage'
  | 'return_in';

export interface StockMovementEntity {
  id: string;
  productId: string;
  type: StockMovementType;
  quantityDelta: string;
  balanceAfter: string;
  reason: string;
  sourceType?: 'purchase' | 'order' | 'manual';
  sourceId?: string;
  expiryDate?: string;
  movedAt: string;
  createdAt: string;
}

export interface CustomerEntity {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryZoneEntity {
  id: string;
  name: string;
  costCup: string;
  estimatedTime?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type OrderStatus = 'quote' | 'confirmed' | 'preparing' | 'delivered' | 'cancelled';

export interface OrderEntity {
  id: string;
  orderNumber: string;
  customerId: string;
  status: OrderStatus;
  currency: CurrencyCode;
  appliedRateToCup: string;
  cupUsdSurchargeSnapshot: string;
  deliveryZoneId?: string;
  deliveryCostCup: string;
  discountCup: string;
  subtotalCup: string;
  totalCup: string;
  totalInOrderCurrency: string;
  paidCup: string;
  historicalCostCupSnapshot: string;
  profitCupSnapshot: string;
  isDelivered: boolean;
  deliveredAt?: string;
  orderedAt: string;
  confirmedAt?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderItemEntity {
  id: string;
  orderId: string;
  itemType: 'product' | 'combo';
  productId?: string;
  comboId?: string;
  nameSnapshot: string;
  unitSnapshot: UnitCode;
  quantity: string;
  unitPriceCupSnapshot: string;
  unitCostCupSnapshot: string;
  subtotalCupSnapshot: string;
}

export interface PaymentEntity {
  id: string;
  customerId: string;
  orderId: string;
  currency: CurrencyCode;
  amount: string;
  appliedRateToCup: string;
  amountCup: string;
  method: string;
  paidAt: string;
  notes?: string;
  createdAt: string;
}

export interface ExpenseEntity {
  id: string;
  category: string;
  description: string;
  currency: CurrencyCode;
  amount: string;
  appliedRateToCup: string;
  amountCup: string;
  deductFromCash: boolean;
  spentAt: string;
  createdAt: string;
}

export interface CashRegisterEntity {
  id: CurrencyCode;
  currency: CurrencyCode;
  balance: string;
  updatedAt: string;
}

export type CashMovementType = 'in' | 'out' | 'fx_out' | 'fx_in' | 'adjustment';

export interface CashMovementEntity {
  id: string;
  currency: CurrencyCode;
  type: CashMovementType;
  amount: string;
  balanceAfter: string;
  description: string;
  sourceType?: 'order_payment' | 'purchase' | 'expense' | 'fx_conversion' | 'manual';
  sourceId?: string;
  fxGainLossCup?: string;
  movedAt: string;
  createdAt: string;
}

export interface AuditLogEntity {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  summary: string;
  createdAt: string;
}
