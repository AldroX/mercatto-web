import Decimal from 'decimal.js';
import { ActiveRatesMap, convertCurrency, computeCupSalePriceFromUsd } from './currency';
import { CURRENCIES, CurrencyCode, CurrencyRoundingMap, d, roundMoney } from './money';
import { convertQuantity, UnitCode } from './units';

export type ProfitCalculationMode = 'markup' | 'margin';

export interface PresentationCostInput {
  totalPrice: Decimal.Value;
  currency: CurrencyCode;
  presentation: 'unit' | 'package';
  /** Quantity of packages or units purchased */
  quantity: Decimal.Value;
  /** Number of units inside each package (when presentation === 'package', else 1) */
  unitsPerPackage: Decimal.Value;
  /** Measurement unit of each item (e.g. 'unit', 'g', 'kg', 'lb', 'ml', 'l') */
  itemUnit: UnitCode;
  /** Net content per single item in `itemUnit` (e.g. 500 g bag -> netWeightPerItem = 500, itemUnit = 'g') */
  netContentPerItem: Decimal.Value;
  extraExpensesInCurrency?: Decimal.Value;
}

export interface UnitCostBreakdown {
  totalCostInOriginalCurrency: Decimal;
  totalBaseUnits: Decimal;
  baseUnit: UnitCode;
  costPerSingleItemInOriginal: Decimal;
  costPerTargetUnitInOriginal: Decimal;
  costPerBaseUnitInCup: Decimal;
  costPerBaseUnitInUsd: Decimal;
}

/**
 * Computes exact cost per minimum unit and per item from a purchase or price observation.
 */
export function computePresentationUnitCost(
  input: PresentationCostInput,
  rates: ActiveRatesMap,
  targetProductUnit: UnitCode
): UnitCostBreakdown {
  const qty = d(input.quantity);
  const perPkg = input.presentation === 'package' ? d(input.unitsPerPackage) : new Decimal(1);
  const netPerItem = d(input.netContentPerItem);
  const extra = d(input.extraExpensesInCurrency ?? 0);

  if (qty.lte(0) || perPkg.lte(0) || netPerItem.lte(0)) {
    throw new Error('Las cantidades, unidades por paquete y contenido neto deben ser mayores que cero.');
  }

  const totalCostOrig = d(input.totalPrice).plus(extra);
  const totalItems = qty.times(perPkg);
  const totalContentInItemUnit = totalItems.times(netPerItem);

  const totalInTargetUnit = convertQuantity(totalContentInItemUnit, input.itemUnit, targetProductUnit);
  if (totalInTargetUnit.lte(0)) {
    throw new Error('La cantidad convertida debe ser mayor que cero.');
  }

  const costPerSingleItem = totalCostOrig.div(totalItems);
  const costPerTargetUnitOrig = totalCostOrig.div(totalInTargetUnit);
  const costPerBaseUnitCup = convertCurrency(costPerTargetUnitOrig, input.currency, 'CUP', rates);
  const costPerBaseUnitUsd = convertCurrency(costPerTargetUnitOrig, input.currency, 'USD', rates);

  return {
    totalCostInOriginalCurrency: totalCostOrig,
    totalBaseUnits: totalInTargetUnit,
    baseUnit: targetProductUnit,
    costPerSingleItemInOriginal: costPerSingleItem,
    costPerTargetUnitInOriginal: costPerTargetUnitOrig,
    costPerBaseUnitInCup: costPerBaseUnitCup,
    costPerBaseUnitInUsd: costPerBaseUnitUsd,
  };
}

/**
 * Markup formula: Price = Cost * (1 + markupPct / 100)
 */
export function priceFromMarkup(cost: Decimal.Value, markupPct: Decimal.Value): Decimal {
  const c = d(cost);
  const m = d(markupPct);
  return c.times(new Decimal(1).plus(m.div(100)));
}

/**
 * Margin formula: Margin = (Price - Cost) / Price => Price = Cost / (1 - marginPct / 100)
 */
export function priceFromMargin(cost: Decimal.Value, marginPct: Decimal.Value): Decimal {
  const c = d(cost);
  const m = d(marginPct);
  if (m.gte(100)) {
    throw new Error('El margen sobre precio de venta debe ser menor al 100%.');
  }
  return c.div(new Decimal(1).minus(m.div(100)));
}

export interface PricingMetrics {
  cost: Decimal;
  sellingPrice: Decimal;
  profit: Decimal;
  /** (Price - Cost) / Cost * 100 */
  markupPct: Decimal;
  /** (Price - Cost) / Price * 100 */
  marginPct: Decimal;
}

export function computePricingMetrics(
  cost: Decimal.Value,
  sellingPrice: Decimal.Value
): PricingMetrics {
  const c = d(cost);
  const p = d(sellingPrice);
  const profit = p.minus(c);
  const markupPct = c.gt(0) ? profit.div(c).times(100) : new Decimal(0);
  const marginPct = p.gt(0) ? profit.div(p).times(100) : new Decimal(0);

  return {
    cost: c,
    sellingPrice: p,
    profit,
    markupPct,
    marginPct,
  };
}

export interface FourCurrencyPricingResult {
  costUsd: Decimal;
  costCup: Decimal;
  rawPrices: Record<CurrencyCode, Decimal>;
  roundedPrices: Record<CurrencyCode, Decimal>;
  metricsByCurrency: Record<CurrencyCode, PricingMetrics>;
  belowMinProfit: boolean;
}

/**
 * Calculates raw & rounded prices in CUP, USD, EUR, USDT from a product/combo USD cost.
 * Uses the commercial CUP rule: PriceUSD * (USD/CUP rate + cupUsdSurcharge).
 */
export function computeFourCurrencyPrices(params: {
  costUsd: Decimal.Value;
  targetProfitPct: Decimal.Value;
  mode?: ProfitCalculationMode;
  minProfitPct?: Decimal.Value;
  rates: ActiveRatesMap;
  cupUsdSurcharge: Decimal.Value;
  roundingRules: CurrencyRoundingMap;
  manualPrice?: { currency: CurrencyCode; amount: Decimal.Value } | null;
}): FourCurrencyPricingResult {
  const costUsd = d(params.costUsd);
  const costCup = convertCurrency(costUsd, 'USD', 'CUP', params.rates);
  const mode = params.mode ?? 'markup';

  let rawUsd: Decimal;
  const rawPrices: Record<CurrencyCode, Decimal> = {
    CUP: new Decimal(0),
    USD: new Decimal(0),
    EUR: new Decimal(0),
    USDT: new Decimal(0),
  };

  if (params.manualPrice) {
    const manualCurr = params.manualPrice.currency;
    const manualVal = d(params.manualPrice.amount);
    if (manualCurr === 'CUP') {
      const effectiveCupRate = params.rates.USD.plus(d(params.cupUsdSurcharge));
      rawUsd = effectiveCupRate.gt(0) ? manualVal.div(effectiveCupRate) : convertCurrency(manualVal, 'CUP', 'USD', params.rates);
    } else {
      rawUsd = convertCurrency(manualVal, manualCurr, 'USD', params.rates);
    }
    rawPrices.USD = rawUsd;
    rawPrices.CUP = manualCurr === 'CUP' ? manualVal : computeCupSalePriceFromUsd(rawUsd, params.rates.USD, params.cupUsdSurcharge);
    rawPrices.EUR = manualCurr === 'EUR' ? manualVal : convertCurrency(rawUsd, 'USD', 'EUR', params.rates);
    rawPrices.USDT = manualCurr === 'USDT' ? manualVal : convertCurrency(rawUsd, 'USD', 'USDT', params.rates);
  } else {
    rawUsd =
      mode === 'margin'
        ? priceFromMargin(costUsd, params.targetProfitPct)
        : priceFromMarkup(costUsd, params.targetProfitPct);

    rawPrices.USD = rawUsd;
    rawPrices.CUP = computeCupSalePriceFromUsd(rawUsd, params.rates.USD, params.cupUsdSurcharge);
    rawPrices.EUR = convertCurrency(rawUsd, 'USD', 'EUR', params.rates);
    rawPrices.USDT = convertCurrency(rawUsd, 'USD', 'USDT', params.rates);
  }

  const roundedPrices: Record<CurrencyCode, Decimal> = {
    CUP: params.manualPrice?.currency === 'CUP' ? d(params.manualPrice.amount) : roundMoney(rawPrices.CUP, params.roundingRules.CUP),
    USD: params.manualPrice?.currency === 'USD' ? d(params.manualPrice.amount) : roundMoney(rawPrices.USD, params.roundingRules.USD),
    EUR: params.manualPrice?.currency === 'EUR' ? d(params.manualPrice.amount) : roundMoney(rawPrices.EUR, params.roundingRules.EUR),
    USDT: params.manualPrice?.currency === 'USDT' ? d(params.manualPrice.amount) : roundMoney(rawPrices.USDT, params.roundingRules.USDT),
  };

  const metricsByCurrency = {} as Record<CurrencyCode, PricingMetrics>;
  for (const curr of CURRENCIES) {
    const costInCurr = convertCurrency(costUsd, 'USD', curr, params.rates);
    metricsByCurrency[curr] = computePricingMetrics(costInCurr, roundedPrices[curr]);
  }

  const minPct = d(params.minProfitPct ?? 0);
  const effectivePct = mode === 'margin' ? metricsByCurrency.USD.marginPct : metricsByCurrency.USD.markupPct;
  const belowMinProfit = effectivePct.lt(minPct);

  return {
    costUsd,
    costCup,
    rawPrices,
    roundedPrices,
    metricsByCurrency,
    belowMinProfit,
  };
}

export interface PriceImpactItem {
  entityType: 'product' | 'combo';
  id: string;
  name: string;
  isManualPrice: boolean;
  beforeCup: Decimal;
  afterCup: Decimal;
  deltaCup: Decimal;
  beforeUsd: Decimal;
  afterUsd: Decimal;
  deltaUsd: Decimal;
  changed: boolean;
}

export function simulatePriceImpact(items: Array<{
  entityType: 'product' | 'combo';
  id: string;
  name: string;
  isManualPrice: boolean;
  currentPriceCup: Decimal.Value;
  currentPriceUsd: Decimal.Value;
  costUsd: Decimal.Value;
  targetProfitPct: Decimal.Value;
  mode?: ProfitCalculationMode;
  minProfitPct?: Decimal.Value;
  manualPrice?: { currency: CurrencyCode; amount: Decimal.Value } | null;
}>, params: {
  rates: ActiveRatesMap;
  cupUsdSurcharge: Decimal.Value;
  roundingRules: CurrencyRoundingMap;
}): PriceImpactItem[] {
  return items.map((item) => {
    const beforeCup = d(item.currentPriceCup);
    const beforeUsd = d(item.currentPriceUsd);

    // Manual prices must NEVER be overwritten automatically
    if (item.isManualPrice) {
      return {
        entityType: item.entityType,
        id: item.id,
        name: item.name,
        isManualPrice: true,
        beforeCup,
        afterCup: beforeCup,
        deltaCup: new Decimal(0),
        beforeUsd,
        afterUsd: beforeUsd,
        deltaUsd: new Decimal(0),
        changed: false,
      };
    }

    const recalc = computeFourCurrencyPrices({
      costUsd: item.costUsd,
      targetProfitPct: item.targetProfitPct,
      mode: item.mode,
      minProfitPct: item.minProfitPct,
      rates: params.rates,
      cupUsdSurcharge: params.cupUsdSurcharge,
      roundingRules: params.roundingRules,
    });

    const afterCup = recalc.roundedPrices.CUP;
    const afterUsd = recalc.roundedPrices.USD;
    const deltaCup = afterCup.minus(beforeCup);
    const deltaUsd = afterUsd.minus(beforeUsd);

    return {
      entityType: item.entityType,
      id: item.id,
      name: item.name,
      isManualPrice: false,
      beforeCup,
      afterCup,
      deltaCup,
      beforeUsd,
      afterUsd,
      deltaUsd,
      changed: !deltaCup.isZero() || !deltaUsd.isZero(),
    };
  });
}
