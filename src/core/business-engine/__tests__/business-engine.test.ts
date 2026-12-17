import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import {
  compareWithCompetitor,
  computeCupSalePriceFromUsd,
  computeFourCurrencyPrices,
  computeFxConversionGainLoss,
  computeHistoricalOrderProfit,
  computePresentationUnitCost,
  computePricingMetrics,
  convertCurrency,
  convertQuantity,
  DEFAULT_ROUNDING_RULES,
  normalizeDecimalString,
  priceFromMargin,
  priceFromMarkup,
  RateRecord,
  resolveAllActiveRates,
  resolveRateForCurrency,
  roundMoney,
  simulatePriceImpact,
} from '../index';

describe('Motor Comercial: Precisión Decimal y Redondeo', () => {
  it('evita errores de punto flotante de JavaScript (0.1 + 0.2 === 0.3)', () => {
    const res = new Decimal('0.1').plus('0.2');
    expect(res.toString()).toBe('0.3');
    expect(normalizeDecimalString(res)).toBe('0.3');
  });

  it('redondea según pasos comerciales (5 CUP hacia arriba, 0.01 USD al más cercano)', () => {
    expect(roundMoney('1231.2', { step: '5', mode: 'up' }).toString()).toBe('1235');
    expect(roundMoney('1230', { step: '5', mode: 'up' }).toString()).toBe('1230');
    expect(roundMoney('3.456', { step: '0.01', mode: 'nearest' }).toString()).toBe('3.46');
    expect(roundMoney('3.454', { step: '0.01', mode: 'down' }).toString()).toBe('3.45');
  });
});

describe('Motor Comercial: Conversiones de Unidades', () => {
  it('convierte entre unidades compatibles con exactitud decimal', () => {
    expect(convertQuantity('2.5', 'kg', 'g').toString()).toBe('2500');
    expect(convertQuantity('1', 'lb', 'g').toString()).toBe('453.59237');
    expect(convertQuantity('1.5', 'l', 'ml').toString()).toBe('1500');
  });

  it('lanza error al convertir familias incompatibles', () => {
    expect(() => convertQuantity('1', 'kg', 'ml')).toThrow(/Unidades incompatibles/);
    expect(() => convertQuantity('1', 'unit', 'g')).toThrow(/Unidades incompatibles/);
  });
});

describe('Motor Comercial: Tasas Temporales y Regla CUP', () => {
  const rates: RateRecord[] = [
    {
      id: 'r1',
      currency: 'USD',
      rateToCup: '300',
      effectiveAt: '2026-12-01T08:00:00.000Z',
      createdAt: '2026-12-01T08:00:00.000Z',
    },
    {
      id: 'r2',
      currency: 'USD',
      rateToCup: '320',
      effectiveAt: '2026-12-10T08:00:00.000Z',
      createdAt: '2026-12-10T08:00:00.000Z',
    },
    {
      id: 'r3',
      currency: 'EUR',
      rateToCup: '340',
      effectiveAt: '2026-12-10T08:00:00.000Z',
      createdAt: '2026-12-10T08:00:00.000Z',
    },
    {
      id: 'r4',
      currency: 'USDT',
      rateToCup: '325',
      effectiveAt: '2026-12-10T08:00:00.000Z',
      createdAt: '2026-12-10T08:00:00.000Z',
    },
  ];

  it('resuelve la tasa vigente respetando el instante temporal', () => {
    expect(resolveRateForCurrency(rates, 'USD', '2026-12-05T12:00:00.000Z')?.toString()).toBe('300');
    expect(resolveRateForCurrency(rates, 'USD', '2026-12-15T12:00:00.000Z')?.toString()).toBe('320');
    expect(resolveRateForCurrency(rates, 'CUP', '2026-12-15T12:00:00.000Z')?.toString()).toBe('1');
  });

  it('aplica regla comercial inicial CUP = Precio USD × (tasa USD/CUP + recargo)', () => {
    const cupPrice = computeCupSalePriceFromUsd('10', '320', '15');
    expect(cupPrice.toString()).toBe('3350'); // 10 * (320 + 15)
  });

  it('convierte entre monedas a través de CUP como moneda base', () => {
    const active = resolveAllActiveRates(rates, '2026-12-15T12:00:00.000Z');
    const usdFromEur = convertCurrency('10', 'EUR', 'USD', active);
    // 10 EUR * 340 = 3400 CUP / 320 = 10.625 USD
    expect(usdFromEur.toString()).toBe('10.625');
  });
});

describe('Motor Comercial: Margen vs Markup, Costo Unitario y Simulación', () => {
  const ratesMap = {
    CUP: new Decimal(1),
    USD: new Decimal(320),
    EUR: new Decimal(340),
    USDT: new Decimal(325),
  };

  it('diferencia estrictamente Markup (% sobre costo) de Margen (% sobre venta)', () => {
    // Costo 100 con 25% markup => Precio 125 => Margen real = 25/125 = 20%
    const fromMarkup = priceFromMarkup('100', '25');
    expect(fromMarkup.toString()).toBe('125');
    const metricsMarkup = computePricingMetrics('100', fromMarkup);
    expect(metricsMarkup.markupPct.toString()).toBe('25');
    expect(metricsMarkup.marginPct.toString()).toBe('20');

    // Costo 100 con 25% margen => Precio = 100 / 0.75 = 133.333... => Markup = 33.333...%
    const fromMargin = priceFromMargin('100', '25');
    const metricsMargin = computePricingMetrics('100', fromMargin);
    expect(metricsMargin.marginPct.toFixed(4)).toBe('25.0000');
    expect(metricsMargin.markupPct.toFixed(2)).toBe('33.33');
  });

  it('calcula el costo por unidad mínima desde una compra por paquete', () => {
    // Caja de 12 paquetes de 500 g = 6000 g = 6 kg por 24 USD + 1.20 USD flete = 25.20 USD => 4.20 USD/kg
    const breakdown = computePresentationUnitCost(
      {
        totalPrice: '24',
        currency: 'USD',
        presentation: 'package',
        quantity: '1',
        unitsPerPackage: '12',
        itemUnit: 'g',
        netContentPerItem: '500',
        extraExpensesInCurrency: '1.20',
      },
      ratesMap,
      'kg'
    );
    expect(breakdown.totalBaseUnits.toString()).toBe('6');
    expect(breakdown.costPerTargetUnitInOriginal.toString()).toBe('4.2');
    expect(breakdown.costPerBaseUnitInUsd.toString()).toBe('4.2');
    expect(breakdown.costPerBaseUnitInCup.toString()).toBe('1344');
  });

  it('calcula precios en las 4 monedas con recargo CUP, redondeo y alerta de ganancia mínima', () => {
    const res = computeFourCurrencyPrices({
      costUsd: '10',
      targetProfitPct: '25',
      mode: 'markup',
      minProfitPct: '25',
      rates: ratesMap,
      cupUsdSurcharge: '10',
      roundingRules: DEFAULT_ROUNDING_RULES,
    });
    // Raw USD = 12.50, CUP = 12.50 * (320 + 10) = 4125
    expect(res.roundedPrices.USD.toString()).toBe('12.5');
    expect(res.roundedPrices.CUP.toString()).toBe('4125');
    expect(res.belowMinProfit).toBe(false);
  });

  it('simula impacto de tasas respetando precios manuales sin sobrescribirlos', () => {
    const sim = simulatePriceImpact(
      [
        {
          entityType: 'product',
          id: 'p1',
          name: 'Producto Auto',
          isManualPrice: false,
          currentPriceCup: '4000',
          currentPriceUsd: '12.5',
          costUsd: '10',
          targetProfitPct: '25',
        },
        {
          entityType: 'product',
          id: 'p2',
          name: 'Producto Manual',
          isManualPrice: true,
          currentPriceCup: '4500',
          currentPriceUsd: '14',
          costUsd: '10',
          targetProfitPct: '25',
        },
      ],
      {
        rates: { ...ratesMap, USD: new Decimal(350) },
        cupUsdSurcharge: '10',
        roundingRules: DEFAULT_ROUNDING_RULES,
      }
    );

    expect(sim[0].changed).toBe(true);
    expect(sim[0].afterCup.toString()).toBe('4500'); // 12.5 * (350+10)
    expect(sim[1].changed).toBe(false);
    expect(sim[1].afterCup.toString()).toBe('4500');
  });
});

describe('Motor Comercial: Competencia, FX y Rentabilidad Histórica', () => {
  const ratesMap = {
    CUP: new Decimal(1),
    USD: new Decimal(320),
    EUR: new Decimal(340),
    USDT: new Decimal(325),
  };

  it('compara precios con competencia en otra unidad y detecta referencias vencidas', () => {
    const cmp = compareWithCompetitor({
      competitorPrice: '1000',
      competitorCurrency: 'CUP',
      competitorQuantity: '500',
      competitorUnit: 'g',
      observedAt: '2026-11-01T00:00:00.000Z',
      maxAgeDays: 15,
      ownProductUnit: 'kg',
      ownCostCupPerUnit: '1400',
      ownSellingPriceCupPerUnit: '1800',
      rates: ratesMap,
      referenceDateIso: '2026-12-17T00:00:00.000Z',
    });

    expect(cmp.competitorUnitCostCup.toString()).toBe('2000'); // 1000 / 0.5 kg
    expect(cmp.savingsCup.toString()).toBe('200'); // 2000 - 1800
    expect(cmp.savingsPct.toString()).toBe('10');
    expect(cmp.isCheaperThanCompetitor).toBe(true);
    expect(cmp.isStale).toBe(true);
  });

  it('calcula ganancia real histórica y ganancia/pérdida cambiaria', () => {
    const profit = computeHistoricalOrderProfit(
      [
        { quantity: '2', unitPriceCupSnapshot: '1500', unitCostCupSnapshot: '1000' },
        { quantity: '1', unitPriceCupSnapshot: '500', unitCostCupSnapshot: '350' },
      ],
      '100' // descuento
    );
    expect(profit.revenueCup.toString()).toBe('3400');
    expect(profit.historicalCostCup.toString()).toBe('2350');
    expect(profit.grossProfitCup.toString()).toBe('1050');

    const fx = computeFxConversionGainLoss({
      fromCurrency: 'USD',
      fromAmount: '100',
      toCurrency: 'CUP',
      toAmountReceived: '32500',
      activeRates: ratesMap,
    });
    expect(fx.fxGainLossCup.toString()).toBe('500');
  });
});
