import React, { useEffect, useMemo, useState } from 'react';
import Decimal from 'decimal.js';
import {
  ActiveRatesMap,
  computePricingMetrics,
  convertCurrency,
  convertQuantity,
  d,
} from '../../core/business-engine';
import {
  ComboEntity,
  ComboItemEntity,
  CustomerEntity,
  OrderEntity,
  OrderItemEntity,
  ProductEntity,
} from '../../core/database/entities';
import { useServices } from '../../core/di/ServiceContext';
import { LoadingState, MoneyText, PageHeader } from '../../shared/components/UiPrimitives';

export const ProfitabilityPage: React.FC = () => {
  const { useCases, dataRevision } = useServices();
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<ProductEntity[]>([]);
  const [combos, setCombos] = useState<ComboEntity[]>([]);
  const [comboItems, setComboItems] = useState<ComboItemEntity[]>([]);
  const [orders, setOrders] = useState<OrderEntity[]>([]);
  const [orderItems, setOrderItems] = useState<OrderItemEntity[]>([]);
  const [customers, setCustomers] = useState<CustomerEntity[]>([]);
  const [rates, setRates] = useState<ActiveRatesMap | null>(null);
  const [tab, setTab] = useState<'products' | 'combos' | 'customers' | 'basics'>('products');

  useEffect(() => {
    let mounted = true;
    (async () => {
      setLoading(true);
      const [prods, cb, ord, custs, activeRates] = await Promise.all([
        useCases.listProducts(),
        useCases.listCombos(),
        useCases.listOrders(),
        useCases.listCustomers(),
        useCases.getActiveRates(),
      ]);
      if (!mounted) return;
      setProducts(prods);
      setCombos(cb.combos);
      setComboItems(cb.items);
      setOrders(ord.orders);
      setOrderItems(ord.items);
      setCustomers(custs);
      setRates(activeRates);
      setLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, [useCases, dataRevision]);

  const prodRankings = useMemo(() => {
    if (!rates) return [];
    const salesByProd = new Map<string, { revenueCup: Decimal; profitCup: Decimal; units: Decimal }>();
    const validIds = new Set(orders.filter((o) => o.status !== 'cancelled' && o.status !== 'quote').map((o) => o.id));

    for (const oi of orderItems) {
      if (!validIds.has(oi.orderId) || oi.itemType !== 'product' || !oi.productId) continue;
      const curr = salesByProd.get(oi.productId) ?? { revenueCup: new Decimal(0), profitCup: new Decimal(0), units: new Decimal(0) };
      const rev = d(oi.subtotalCupSnapshot);
      const cost = d(oi.quantity).times(d(oi.unitCostCupSnapshot));
      curr.revenueCup = curr.revenueCup.plus(rev);
      curr.profitCup = curr.profitCup.plus(rev.minus(cost));
      curr.units = curr.units.plus(d(oi.quantity));
      salesByProd.set(oi.productId, curr);
    }

    return products
      .map((p) => {
        const costCup = convertCurrency(p.replacementCostUsd, 'USD', 'CUP', rates);
        const unitMetrics = computePricingMetrics(costCup, p.priceCup);
        const sold = salesByProd.get(p.id);
        return {
          product: p,
          unitMetrics,
          soldRevenueCup: sold?.revenueCup ?? new Decimal(0),
          soldProfitCup: sold?.profitCup ?? new Decimal(0),
          soldUnits: sold?.units ?? new Decimal(0),
        };
      })
      .sort((a, b) => b.unitMetrics.marginPct.minus(a.unitMetrics.marginPct).toNumber());
  }, [products, orders, orderItems, rates]);

  const customerRankings = useMemo(() => {
    const map = new Map<string, { revenueCup: Decimal; profitCup: Decimal; count: number }>();
    for (const o of orders) {
      if (o.status === 'cancelled' || o.status === 'quote') continue;
      const curr = map.get(o.customerId) ?? { revenueCup: new Decimal(0), profitCup: new Decimal(0), count: 0 };
      curr.revenueCup = curr.revenueCup.plus(d(o.totalCup));
      curr.profitCup = curr.profitCup.plus(d(o.profitCupSnapshot));
      curr.count += 1;
      map.set(o.customerId, curr);
    }
    return customers
      .map((c) => ({
        customer: c,
        ...(map.get(c.id) ?? { revenueCup: new Decimal(0), profitCup: new Decimal(0), count: 0 }),
      }))
      .sort((a, b) => b.profitCup.minus(a.profitCup).toNumber());
  }, [customers, orders]);

  const prodMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  if (loading || !rates) return <LoadingState label="Calculando rentabilidad..." />;

  const basicProducts = prodRankings.filter((r) => r.product.isBasicProduct);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Análisis de rentabilidad"
        description="Identifica productos, combos y clientes más y menos rentables, aporte por componente en combos y sección dedicada a productos básicos."
      />

      <div className="inline-flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
        {(
          [
            ['products', 'Productos'],
            ['combos', 'Combos y aportes'],
            ['customers', 'Clientes'],
            ['basics', `Productos básicos (${basicProducts.length})`],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${
              tab === k ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {(tab === 'products' || tab === 'basics') && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-3 px-4">Producto</th>
                <th className="py-3 px-3 text-right">Precio (CUP)</th>
                <th className="py-3 px-3 text-right">Ganancia / u</th>
                <th className="py-3 px-3 text-right">Markup %</th>
                <th className="py-3 px-3 text-right">Margen %</th>
                <th className="py-3 px-4 text-right">Ganancia vendida</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(tab === 'basics' ? basicProducts : prodRankings).map((row) => (
                <tr key={row.product.id}>
                  <td className="py-3 px-4 font-medium">{row.product.name}</td>
                  <td className="py-3 px-3 text-right"><MoneyText value={row.product.priceCup} currency="CUP" /></td>
                  <td className="py-3 px-3 text-right"><MoneyText value={row.unitMetrics.profit.toString()} currency="CUP" /></td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">{row.unitMetrics.markupPct.toFixed(1)}%</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">{row.unitMetrics.marginPct.toFixed(1)}%</td>
                  <td className="py-3 px-4 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                    <MoneyText value={row.soldProfitCup.toString()} currency="CUP" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'combos' && (
        <div className="space-y-4">
          {combos.map((combo) => {
            const metrics = computePricingMetrics(combo.costCup, combo.priceCup);
            const items = comboItems.filter((ci) => ci.comboId === combo.id);
            return (
              <div key={combo.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <div>
                    <h2 className="font-semibold">{combo.name}</h2>
                    <div className="text-xs text-slate-500">
                      Margen real: {metrics.marginPct.toFixed(1)}% · Markup: {metrics.markupPct.toFixed(1)}%
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                      +<MoneyText value={metrics.profit.toString()} currency="CUP" />
                    </div>
                    <div className="text-xs text-slate-500">Precio <MoneyText value={combo.priceCup} currency="CUP" /></div>
                  </div>
                </div>
                <div className="border-t border-slate-100 dark:border-slate-800 pt-2 space-y-1 text-xs">
                  <div className="font-medium text-slate-500">Aporte de cada producto al costo del combo:</div>
                  {items.map((ci) => {
                    const p = prodMap.get(ci.productId);
                    if (!p) return null;
                    const qtyInP = convertQuantity(ci.quantity, ci.unit, p.unit);
                    const costUsd = qtyInP.times(d(p.replacementCostUsd));
                    const pct = d(combo.costUsd).gt(0) ? costUsd.div(d(combo.costUsd)).times(100) : new Decimal(0);
                    return (
                      <div key={ci.id} className="flex justify-between">
                        <span>{p.name} ({ci.quantity} {ci.unit})</span>
                        <span className="font-mono tabular-nums">{pct.toFixed(1)}% del costo</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'customers' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-3 px-4">Cliente</th>
                <th className="py-3 px-3 text-right">Pedidos</th>
                <th className="py-3 px-3 text-right">Facturación</th>
                <th className="py-3 px-4 text-right">Ganancia aportada</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {customerRankings.map((r) => (
                <tr key={r.customer.id}>
                  <td className="py-3 px-4 font-medium">{r.customer.name}</td>
                  <td className="py-3 px-3 text-right font-mono">{r.count}</td>
                  <td className="py-3 px-3 text-right"><MoneyText value={r.revenueCup.toString()} currency="CUP" /></td>
                  <td className="py-3 px-4 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                    <MoneyText value={r.profitCup.toString()} currency="CUP" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
