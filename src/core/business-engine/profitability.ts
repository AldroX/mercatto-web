import Decimal from 'decimal.js';
import { ActiveRatesMap, convertCurrency } from './currency';
import { CurrencyCode, d } from './money';
import { convertQuantity, UnitCode } from './units';

export interface CompetitorComparisonResult {
  competitorUnitCostCup: Decimal;
  competitorUnitCostUsd: Decimal;
  ownSellingPriceCup: Decimal;
  savingsCup: Decimal;
  savingsPct: Decimal;
  /** Positive means our selling price is cheaper than competitor */
  isCheaperThanCompetitor: boolean;
  /** Comparison against own replacement cost */
  spreadVsOwnCostCup: Decimal;
  ageDays: number;
  isStale: boolean;
}

export function compareWithCompetitor(params: {
  competitorPrice: Decimal.Value;
  competitorCurrency: CurrencyCode;
  competitorQuantity: Decimal.Value;
  competitorUnit: UnitCode;
  observedAt: string;
  maxAgeDays: number;
  ownProductUnit: UnitCode;
  ownCostCupPerUnit: Decimal.Value;
  ownSellingPriceCupPerUnit: Decimal.Value;
  rates: ActiveRatesMap;
  referenceDateIso?: string;
}): CompetitorComparisonResult {
  const qtyInOwnUnit = convertQuantity(
    params.competitorQuantity,
    params.competitorUnit,
    params.ownProductUnit
  );
  if (qtyInOwnUnit.lte(0)) {
    throw new Error('La cantidad de referencia de competencia debe ser mayor que cero.');
  }

  const totalCompCup = convertCurrency(
    params.competitorPrice,
    params.competitorCurrency,
    'CUP',
    params.rates
  );
  const compUnitCup = totalCompCup.div(qtyInOwnUnit);
  const compUnitUsd = convertCurrency(compUnitCup, 'CUP', 'USD', params.rates);

  const ownSellCup = d(params.ownSellingPriceCupPerUnit);
  const ownCostCup = d(params.ownCostCupPerUnit);

  const savingsCup = compUnitCup.minus(ownSellCup);
  const savingsPct = compUnitCup.gt(0) ? savingsCup.div(compUnitCup).times(100) : new Decimal(0);
  const spreadVsOwnCostCup = compUnitCup.minus(ownCostCup);

  const refTime = Date.parse(params.referenceDateIso ?? new Date().toISOString());
  const obsTime = Date.parse(params.observedAt);
  const ageDays = Math.max(0, Math.floor((refTime - obsTime) / (1000 * 60 * 60 * 24)));

  return {
    competitorUnitCostCup: compUnitCup,
    competitorUnitCostUsd: compUnitUsd,
    ownSellingPriceCup: ownSellCup,
    savingsCup,
    savingsPct,
    isCheaperThanCompetitor: savingsCup.gt(0),
    spreadVsOwnCostCup,
    ageDays,
    isStale: ageDays > params.maxAgeDays,
  };
}

export interface FxGainLossResult {
  fromCurrency: CurrencyCode;
  toCurrency: CurrencyCode;
  fromAmount: Decimal;
  toAmount: Decimal;
  appliedRateCupFrom: Decimal;
  appliedRateCupTo: Decimal;
  expectedToAmountAtCurrentRates: Decimal;
  /** Difference in CUP between value received and value given using active rates */
  fxGainLossCup: Decimal;
}

/**
 * Identifies foreign exchange gain or loss when converting cash balances
 * at a negotiated/real rate versus the current active benchmark rates.
 */
export function computeFxConversionGainLoss(params: {
  fromCurrency: CurrencyCode;
  fromAmount: Decimal.Value;
  toCurrency: CurrencyCode;
  toAmountReceived: Decimal.Value;
  activeRates: ActiveRatesMap;
}): FxGainLossResult {
  const fromAmt = d(params.fromAmount);
  const toAmt = d(params.toAmountReceived);
  const valueGivenCup = convertCurrency(fromAmt, params.fromCurrency, 'CUP', params.activeRates);
  const valueReceivedCup = convertCurrency(toAmt, params.toCurrency, 'CUP', params.activeRates);
  const expectedToAmount = convertCurrency(fromAmt, params.fromCurrency, params.toCurrency, params.activeRates);

  return {
    fromCurrency: params.fromCurrency,
    toCurrency: params.toCurrency,
    fromAmount: fromAmt,
    toAmount: toAmt,
    appliedRateCupFrom: params.activeRates[params.fromCurrency],
    appliedRateCupTo: params.activeRates[params.toCurrency],
    expectedToAmountAtCurrentRates: expectedToAmount,
    fxGainLossCup: valueReceivedCup.minus(valueGivenCup),
  };
}

export interface HistoricalProfitSummary {
  revenueCup: Decimal;
  historicalCostCup: Decimal;
  grossProfitCup: Decimal;
  grossMarginPct: Decimal;
  grossMarkupPct: Decimal;
}

export function computeHistoricalOrderProfit(
  items: ReadonlyArray<{
    quantity: Decimal.Value;
    unitPriceCupSnapshot: Decimal.Value;
    unitCostCupSnapshot: Decimal.Value;
  }>,
  orderDiscountCup: Decimal.Value = 0
): HistoricalProfitSummary {
  let grossRevenue = new Decimal(0);
  let totalCost = new Decimal(0);

  for (const item of items) {
    const qty = d(item.quantity);
    grossRevenue = grossRevenue.plus(qty.times(d(item.unitPriceCupSnapshot)));
    totalCost = totalCost.plus(qty.times(d(item.unitCostCupSnapshot)));
  }

  const revenueCup = Decimal.max(0, grossRevenue.minus(d(orderDiscountCup)));
  const grossProfitCup = revenueCup.minus(totalCost);
  const grossMarginPct = revenueCup.gt(0) ? grossProfitCup.div(revenueCup).times(100) : new Decimal(0);
  const grossMarkupPct = totalCost.gt(0) ? grossProfitCup.div(totalCost).times(100) : new Decimal(0);

  return {
    revenueCup,
    historicalCostCup: totalCost,
    grossProfitCup,
    grossMarginPct,
    grossMarkupPct,
  };
}
