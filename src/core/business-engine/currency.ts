import Decimal from 'decimal.js';
import { CURRENCIES, CurrencyCode, d } from './money';

export interface RateRecord {
  id: string;
  currency: Exclude<CurrencyCode, 'CUP'>;
  /** How many CUP equal 1 unit of `currency` */
  rateToCup: string;
  /** ISO timestamp when this rate becomes effective */
  effectiveAt: string;
  createdAt: string;
  notes?: string;
}

export type ActiveRatesMap = Record<CurrencyCode, Decimal>;

/**
 * Temporal Rate Resolution Rule:
 * Selects the rate record with the highest `effectiveAt <= targetIso`
 * (tie-broken by `createdAt` descending). If no record exists on or before
 * `targetIso`, falls back to the earliest available record chronologically.
 */
export function resolveRateForCurrency(
  rates: readonly RateRecord[],
  currency: CurrencyCode,
  targetIso: string = new Date().toISOString()
): Decimal | null {
  if (currency === 'CUP') {
    return new Decimal(1);
  }

  const matching = rates.filter((r) => r.currency === currency);
  if (matching.length === 0) return null;

  const targetTime = Date.parse(targetIso);

  const validBeforeOrAt = matching
    .filter((r) => Date.parse(r.effectiveAt) <= targetTime)
    .sort((a, b) => {
      const diff = Date.parse(b.effectiveAt) - Date.parse(a.effectiveAt);
      if (diff !== 0) return diff;
      return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    });

  if (validBeforeOrAt.length > 0) {
    return d(validBeforeOrAt[0].rateToCup);
  }

  // Fallback: earliest rate recorded
  const sortedAsc = [...matching].sort(
    (a, b) => Date.parse(a.effectiveAt) - Date.parse(b.effectiveAt)
  );
  return d(sortedAsc[0].rateToCup);
}

export function resolveAllActiveRates(
  rates: readonly RateRecord[],
  targetIso: string = new Date().toISOString()
): ActiveRatesMap {
  const result: Record<CurrencyCode, Decimal> = {
    CUP: new Decimal(1),
    USD: new Decimal(1),
    EUR: new Decimal(1),
    USDT: new Decimal(1),
  };

  for (const curr of CURRENCIES) {
    const resolved = resolveRateForCurrency(rates, curr, targetIso);
    if (resolved && resolved.gt(0)) {
      result[curr] = resolved;
    }
  }
  return result;
}

/**
 * Standard currency conversion through CUP as base currency.
 * Used for costs, inventory valuation, expenses, and accounting conversions.
 */
export function convertCurrency(
  amount: Decimal.Value,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: ActiveRatesMap
): Decimal {
  const dec = d(amount);
  if (from === to) return dec;

  const fromRate = rates[from];
  const toRate = rates[to];

  if (!fromRate || fromRate.lte(0)) {
    throw new Error(`Tasa inválida o faltante para moneda origen: ${from}`);
  }
  if (!toRate || toRate.lte(0)) {
    throw new Error(`Tasa inválida o faltante para moneda destino: ${to}`);
  }

  const inCup = dec.times(fromRate);
  return inCup.div(toRate);
}

/**
 * Regla comercial inicial para precio de venta en CUP:
 * Precio en USD × (tasa USD/CUP + recargo configurado).
 */
export function computeCupSalePriceFromUsd(
  priceUsd: Decimal.Value,
  usdToCupRate: Decimal.Value,
  cupUsdSurcharge: Decimal.Value
): Decimal {
  const effectiveCupRate = d(usdToCupRate).plus(d(cupUsdSurcharge));
  if (effectiveCupRate.lte(0)) {
    throw new Error('La tasa efectiva USD/CUP con recargo debe ser mayor que cero.');
  }
  return d(priceUsd).times(effectiveCupRate);
}

/**
 * Converts a base price in CUP into all four supported currencies, applying
 * the configured CUP surcharge rule when deriving CUP from USD.
 */
export function convertSalePriceToAllCurrencies(
  basePriceUsd: Decimal.Value,
  rates: ActiveRatesMap,
  cupUsdSurcharge: Decimal.Value
): Record<CurrencyCode, Decimal> {
  const usd = d(basePriceUsd);
  const cup = computeCupSalePriceFromUsd(usd, rates.USD, cupUsdSurcharge);
  const eur = convertCurrency(usd, 'USD', 'EUR', rates);
  const usdt = convertCurrency(usd, 'USD', 'USDT', rates);
  return { CUP: cup, USD: usd, EUR: eur, USDT: usdt };
}
