import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Boxes, ClipboardList, Layers, Package } from 'lucide-react';
import Decimal from 'decimal.js';
import { ActiveRatesMap, compareWithCompetitor, d, formatMoney } from '../../core/business-engine';
import { useServices } from '../../core/di/ServiceContext';
import {
  ComboEntity,
  CompetitorPriceEntity,
  OrderEntity,
  ProductEntity,
  StockEntity,
} from '../../core/database/entities';
import { ChartCanvas } from '../../shared/components/ChartCanvas';
import { LoadingState, MoneyText, PageHeader, primaryBtnClass } from '../../shared/components/UiPrimitives';
import { AppRoute } from '../../shared/navigation/AppShell';

export const DashboardPage: React.FC<{ onNavigate: (r: AppRoute) => void }> = ({ onNavigate }) => {
  const { useCases, settings, dataRevision } = useServices();
  const [loading, setLoading] = useState(true);
  const [rates, setRates] = useState<ActiveRatesMap | null>(null);
  const [products, setProducts] = useState<ProductEntity[]>([]);
  const [combos, setCombos] = useState<ComboEntity[]>([]);
  const [orders, setOrders] = useState<OrderEntity[]>([]);
  const [stocks, setStocks] = useState<StockEntity[]>([]);
  const [compPrices, setCompPrices] = useState<CompetitorPriceEntity[]>([]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      setLoading(true);
      const [activeRates, prods, comboData, orderData, stockList, cpList] = await Promise.all([
        useCases.getActiveRates(),
        useCases.listProducts(),
        useCases.listCombos(),
        useCases.listOrders(),
        useCases.listStocks(),
        useCases.listCompetitorPrices(),
      ]);
      if (!mounted) return;
      setRates(activeRates);
      setProducts(prods);
      setCombos(comboData.combos);
      setOrders(orderData.orders);
      setStocks(stockList);
      setCompPrices(cpList);
      setLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, [useCases, dataRevision]);

  const metrics = useMemo(() => {
    const validOrders = orders.filter((o) => o.status !== 'cancelled' && o.status !== 'quote');
    const pendingOrders = orders.filter((o) => o.status === 'confirmed' || o.status === 'preparing');
    const salesCup = validOrders.reduce((acc, o) => acc.plus(d(o.totalCup)), new Decimal(0));
    const profitCup = validOrders.reduce((acc, o) => acc.plus(d(o.profitCupSnapshot)), new Decimal(0));

    const stockMap = new Map(stocks.map((s) => [s.productId, s]));
    const lowStockProducts = products.filter((p) => {
      const s = stockMap.get(p.id);
      const qty = d(s?.quantityOnHand ?? 0);
      return qty.lte(d(p.minStock));
    });

    const maxAge = settings?.competitorMaxAgeDays ?? 15;
    const prodMap = new Map(products.map((p) => [p.id, p]));
    const staleCompetitors = compPrices.filter((cp) => {
      if (!cp.productId || !rates) return false;
      const prod = prodMap.get(cp.productId);
      if (!prod) return false;
      try {
        const res = compareWithCompetitor({
          competitorPrice: cp.price,
          competitorCurrency: cp.currency,
          competitorQuantity: cp.quantity,
          competitorUnit: cp.unit,
          observedAt: cp.observedAt,
          maxAgeDays: maxAge,
          ownProductUnit: prod.unit,
          ownCostCupPerUnit: d(prod.replacementCostUsd).times(rates.USD),
          ownSellingPriceCupPerUnit: prod.priceCup,
          rates,
        });
        return res.isStale;
      } catch {
        return false;
      }
    });

    return {
      pendingCount: pendingOrders.length,
      salesCup: salesCup.toString(),
      profitCup: profitCup.toString(),
      lowStockProducts,
      staleCount: staleCompetitors.length,
      recentOrders: validOrders.slice(0, 6),
    };
  }, [orders, products, stocks, compPrices, rates, settings]);

  const chartConfig = useMemo(() => {
    const byDate = new Map<string, { sales: Decimal; profit: Decimal }>();
    const valid = [...orders]
      .filter((o) => o.status !== 'cancelled' && o.status !== 'quote')
      .sort((a, b) => Date.parse(a.orderedAt) - Date.parse(b.orderedAt));

    for (const o of valid) {
      const day = o.orderedAt.slice(0, 10);
      const curr = byDate.get(day) ?? { sales: new Decimal(0), profit: new Decimal(0) };
      curr.sales = curr.sales.plus(d(o.totalCup));
      curr.profit = curr.profit.plus(d(o.profitCupSnapshot));
      byDate.set(day, curr);
    }

    const labels = Array.from(byDate.keys()).slice(-10);
    return {
      type: 'bar' as const,
      data: {
        labels: labels.length ? labels : ['Sin ventas'],
        datasets: [
          {
            label: 'Ventas (CUP)',
            data: labels.length ? labels.map((l) => byDate.get(l)!.sales.toNumber()) : [0],
            backgroundColor: '#0F4C5C',
            borderRadius: 4,
          },
          {
            label: 'Ganancia bruta (CUP)',
            data: labels.length ? labels.map((l) => byDate.get(l)!.profit.toNumber()) : [0],
            backgroundColor: '#0D9488',
            borderRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom' as const } },
      },
    };
  }, [orders]);

  if (loading || !rates) return <LoadingState label="Calculando resumen comercial..." />;

  const locale = settings?.locale ?? 'es-ES';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Resumen comercial"
        description="Estado operativo en tiempo real desde tus registros locales en IndexedDB."
        actions={
          <button type="button" onClick={() => onNavigate('orders')} className={primaryBtnClass}>
            Nuevo pedido
            <ArrowRight className="w-4 h-4" />
          </button>
        }
      />

      {/* Active Exchange Rates Strip */}
      <section aria-label="Tasas de cambio vigentes" className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {(['USD', 'EUR', 'USDT'] as const).map((curr) => (
          <div
            key={curr}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center justify-between"
          >
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                1 {curr} vigente · Recargo CUP {curr === 'USD' ? `+${settings?.cupUsdSurcharge ?? '0'}` : 'base'}
              </div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {formatMoney(rates[curr].toString(), 'CUP', { locale })}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('rates')}
              className="text-xs font-medium text-[#0F4C5C] dark:text-[#58C4E0] hover:underline whitespace-nowrap"
            >
              Actualizar
            </button>
          </div>
        ))}
      </section>

      {/* Primary KPI Grid */}
      <section aria-label="Indicadores principales" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Catálogo activo</span>
            <Package className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">{products.length}</div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {combos.length} combos configurados
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Pedidos pendientes</span>
            <ClipboardList className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">{metrics.pendingCount}</div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Confirmados o en preparación
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Ventas acumuladas</span>
            <Layers className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-2 text-xl font-semibold">
            <MoneyText value={metrics.salesCup} currency="CUP" />
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Sobre pedidos confirmados
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Ganancia bruta estimada</span>
            <Boxes className="w-4 h-4 text-slate-400" aria-hidden="true" />
          </div>
          <div className="mt-2 text-xl font-semibold text-emerald-700 dark:text-emerald-400">
            <MoneyText value={metrics.profitCup} currency="CUP" />
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Calculada con costo histórico
          </div>
        </div>
      </section>

      {/* Chart + Operational Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold">Ventas y ganancia por fecha</h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Últimos 10 días con operación</span>
          </div>
          <ChartCanvas config={chartConfig} height={240} ariaLabel="Gráfico de ventas y ganancias en CUP" />
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h2 className="text-base font-semibold">Alertas operativas</h2>

          <div className="space-y-3 text-sm">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    metrics.lowStockProducts.length > 0 ? 'text-amber-600' : 'text-emerald-600'
                  }`}
                  aria-hidden="true"
                />
                <div>
                  <div className="font-medium">Stock bajo</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {metrics.lowStockProducts.length > 0
                      ? `${metrics.lowStockProducts.length} producto(s) por debajo o igual al mínimo`
                      : 'Todos los productos sobre el mínimo'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="text-xs font-medium text-[#0F4C5C] dark:text-[#58C4E0] hover:underline shrink-0"
              >
                Revisar
              </button>
            </div>

            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    metrics.staleCount > 0 ? 'text-amber-600' : 'text-emerald-600'
                  }`}
                  aria-hidden="true"
                />
                <div>
                  <div className="font-medium">Referencias de competencia</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {metrics.staleCount > 0
                      ? `${metrics.staleCount} referencia(s) superan ${settings?.competitorMaxAgeDays ?? 15} días`
                      : 'Referencias actualizadas o sin vencimiento'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('competition')}
                className="text-xs font-medium text-[#0F4C5C] dark:text-[#58C4E0] hover:underline shrink-0"
              >
                Ver
              </button>
            </div>

            <div>
              <div className="font-medium mb-1">Respaldo local ZIP</div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {settings?.lastBackupAt
                  ? `Último respaldo: ${new Date(settings.lastBackupAt).toLocaleString(locale)}`
                  : 'Aún no has exportado un respaldo ZIP. Hazlo periódicamente para proteger tus datos.'}
              </p>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="mt-2 text-xs font-medium text-[#0F4C5C] dark:text-[#58C4E0] hover:underline"
              >
                Ir a respaldos y ajustes
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
