import Decimal from 'decimal.js';

// Configure high precision for commercial & FX arithmetic
Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export type CurrencyCode = 'CUP' | 'USD' | 'EUR' | 'USDT';

export const CURRENCIES: readonly CurrencyCode[] = ['CUP', 'USD', 'EUR', 'USDT'] as const;

export type RoundingStep = 'none' | '0.01' | '0.1' | '1' | '5' | '10' | '50' | '100';
export type RoundingMode = 'nearest' | 'up' | 'down';

export interface CurrencyRoundingRule {
  step: RoundingStep;
  mode: RoundingMode;
}

export type CurrencyRoundingMap = Record<CurrencyCode, CurrencyRoundingRule>;

export const DEFAULT_ROUNDING_RULES: CurrencyRoundingMap = {
  CUP: { step: '5', mode: 'up' },
  USD: { step: '0.01', mode: 'nearest' },
  EUR: { step: '0.01', mode: 'nearest' },
  USDT: { step: '0.01', mode: 'nearest' },
};

export function d(value: Decimal.Value | null | undefined): Decimal {
  if (value === null || value === undefined || value === '') {
    return new Decimal(0);
  }
  return new Decimal(value);
}

/**
 * Normalizes a numeric value to a canonical fixed-decimal string for safe IndexedDB persistence.
 * Never persists NaN or Infinity.
 */
export function normalizeDecimalString(value: Decimal.Value, scale = 6): string {
  const dec = new Decimal(value);
  if (!dec.isFinite()) {
    throw new Error(`Valor decimal inválido: ${String(value)}`);
  }
  return dec.toFixed(scale).replace(/\.?0+$/, '') || '0';
}

export function roundMoney(
  value: Decimal.Value,
  rule: CurrencyRoundingRule,
  defaultDecimals = 2
): Decimal {
  const dec = d(value);
  if (rule.step === 'none') {
    const mode =
      rule.mode === 'up'
        ? Decimal.ROUND_CEIL
        : rule.mode === 'down'
          ? Decimal.ROUND_FLOOR
          : Decimal.ROUND_HALF_UP;
    return dec.toDecimalPlaces(defaultDecimals, mode);
  }

  const stepDec = new Decimal(rule.step);
  const divided = dec.div(stepDec);
  const roundedUnits =
    rule.mode === 'up'
      ? divided.ceil()
      : rule.mode === 'down'
        ? divided.floor()
        : divided.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return roundedUnits.times(stepDec);
}

export function formatMoney(
  value: Decimal.Value,
  currency: CurrencyCode,
  options?: { locale?: string; decimals?: number }
): string {
  const dec = d(value);
  const decimals = options?.decimals ?? (currency === 'CUP' ? 2 : 2);
  const locale = options?.locale ?? 'es-ES';
  const rounded = dec.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
  const parts = rounded.toFixed(decimals).split('.');
  const intPart = parts[0];
  const fracPart = parts[1];

  // Format integer grouping deterministically without floating point conversion
  const isNeg = intPart.startsWith('-');
  const digits = isNeg ? intPart.slice(1) : intPart;
  const sep = locale.startsWith('en') ? ',' : ' ';
  const decSep = locale.startsWith('en') ? '.' : ',';
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  const formattedNum = `${isNeg ? '-' : ''}${grouped}${decimals > 0 ? decSep + fracPart : ''}`;

  switch (currency) {
    case 'CUP':
      return `${formattedNum} CUP`;
    case 'USD':
      return `$${formattedNum} USD`;
    case 'EUR':
      return `€${formattedNum} EUR`;
    case 'USDT':
      return `${formattedNum} USDT`;
  }
}

export function sumDecimals(values: readonly Decimal.Value[]): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(d(v)), new Decimal(0));
}

export function isPositiveDecimal(value: Decimal.Value): boolean {
  try {
    const dec = new Decimal(value);
    return dec.isFinite() && dec.gt(0);
  } catch {
    return false;
  }
}

export function isNonNegativeDecimal(value: Decimal.Value): boolean {
  try {
    const dec = new Decimal(value);
    return dec.isFinite() && dec.gte(0);
  } catch {
    return false;
  }
}
