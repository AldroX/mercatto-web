import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, ShieldCheck } from 'lucide-react';
import Decimal from 'decimal.js';
import { ActiveRatesMap, convertCurrency, d } from '../../core/business-engine';
import {
  ProductEntity,
  StockEntity,
  StockMovementEntity,
  StockMovementType,
} from '../../core/database/entities';
import { useServices } from '../../core/di/ServiceContext';
import { useToast } from '../../shared/components/ToastContext';
import {
  EmptyState,
  FieldLabel,
  inputClass,
  LoadingState,
  ModalDialog,
  MoneyText,
  PageHeader,
  primaryBtnClass,
  secondaryBtnClass,
} from '../../shared/components/UiPrimitives';

const MOVEMENT_LABELS: Record<StockMovementType, string> = {
  purchase_in: 'Entrada por compra',
  sale_out: 'Salida por venta',
  adjustment_in: 'Ajuste positivo',
  adjustment_out: 'Ajuste negativo',
  shrinkage: 'Merma / pérdida',
  return_in: 'Devolución',
};

export const InventoryPage: React.FC = () => {
  const { useCases, settings, notifyDataChanged, dataRevision } = useServices();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<ProductEntity[]>([]);
  const [stocks, setStocks] = useState<StockEntity[]>([]);
  const [movements, setMovements] = useState<StockMovementEntity[]>([]);
  const [rates, setRates] = useState<ActiveRatesMap | null>(null);

  const [movOpen, setMovOpen] = useState(false);
  const [selProdId, setSelProdId] = useState('');
  const [movType, setMovType] = useState<StockMovementType>('adjustment_in');
  const [qty, setQty] = useState('1');
  const [reason, setReason] = useState('');
  const [expiry, setExpiry] = useState('');

  const load = async () => {
    setLoading(true);
    const [prods, st, movs, activeRates] = await Promise.all([
      useCases.listProducts(),
      useCases.listStocks(),
      useCases.listStockMovements(),
      useCases.getActiveRates(),
    ]);
    setProducts(prods);
    setStocks(st);
    setMovements(movs);
    setRates(activeRates);
    if (!selProdId && prods.length > 0) setSelProdId(prods[0].id);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, [dataRevision]);

  const prodMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const stockMap = useMemo(() => new Map(stocks.map((s) => [s.productId, s])), [stocks]);

  const valuation = useMemo(() => {
    if (!rates) return { cup: '0', usd: '0', eur: '0', usdt: '0' };
    let totalUsd = new Decimal(0);
    for (const p of products) {
      const s = stockMap.get(p.id);
      const q = d(s?.quantityOnHand ?? 0);
      totalUsd = totalUsd.plus(q.times(d(p.replacementCostUsd)));
    }
    return {
      usd: totalUsd.toString(),
      cup: convertCurrency(totalUsd, 'USD', 'CUP', rates).toString(),
      eur: convertCurrency(totalUsd, 'USD', 'EUR', rates).toString(),
      usdt: convertCurrency(totalUsd, 'USD', 'USDT', rates).toString(),
    };
  }, [products, stockMap, rates]);

  const handleRegisterMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await useCases.registerManualStockMovement({
        productId: selProdId,
        type: movType,
        quantity: qty,
        reason,
        expiryDate: expiry || undefined,
      });
      setMovOpen(false);
      setReason('');
      setExpiry('');
      notifyDataChanged();
      await load();
      showToast('Movimiento de inventario registrado.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error registrando movimiento', 'error');
    }
  };

  const verifyAllIntegrity = async () => {
    let mismatches = 0;
    for (const p of products) {
      const res = await useCases.verifyStockIntegrity(p.id);
      if (!res.consistent) mismatches++;
    }
    if (mismatches === 0) {
      showToast(`Integridad verificada: ${products.length} productos coinciden exactamente con el historial de movimientos.`, 'success');
    } else {
      showToast(`Se detectaron ${mismatches} discrepancias en el historial.`, 'error');
    }
  };

  if (loading || !rates) return <LoadingState label="Cargando inventario..." />;
  const locale = settings?.locale ?? 'es-ES';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventario trazable"
        description="Control por movimientos (entradas, salidas, mermas, devoluciones y ajustes) y valoración en las 4 monedas."
        actions={
          <>
            <button type="button" onClick={verifyAllIntegrity} className={secondaryBtnClass}>
              <ShieldCheck className="w-4 h-4" />
              Verificar integridad
            </button>
            <button
              type="button"
              onClick={() => setMovOpen(true)}
              disabled={products.length === 0}
              className={primaryBtnClass}
            >
              <ArrowUpDown className="w-4 h-4" />
              Registrar movimiento
            </button>
          </>
        }
      />

      {/* Valuation in 4 currencies */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {(['CUP', 'USD', 'EUR', 'USDT'] as const).map((curr) => (
          <div key={curr} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="text-xs text-slate-500">Valoración inventario ({curr})</div>
            <div className="mt-1 text-lg font-semibold">
              <MoneyText value={valuation[curr.toLowerCase() as keyof typeof valuation]} currency={curr} />
            </div>
          </div>
        ))}
      </section>

      {products.length === 0 ? (
        <EmptyState title="Sin productos en inventario" description="Agrega productos para controlar existencias y movimientos." />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Stock levels */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h2 className="text-base font-semibold mb-3">Existencias actuales</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                    <th className="py-2 pr-3">Producto</th>
                    <th className="py-2 pr-3 text-right">Existencia</th>
                    <th className="py-2 pr-3 text-right">Mínimo</th>
                    <th className="py-2 pr-3">Vencimiento</th>
                    <th className="py-2 text-right">Valor (CUP)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {products.map((p) => {
                    const s = stockMap.get(p.id);
                    const q = d(s?.quantityOnHand ?? 0);
                    const low = q.lte(d(p.minStock));
                    const valCup = q.times(d(p.replacementCostUsd)).times(rates.USD);
                    return (
                      <tr key={p.id}>
                        <td className="py-2.5 pr-3 font-medium">
                          {p.name}
                          {low && <span className="ml-2 text-xs text-amber-700 dark:text-amber-400">· Stock bajo</span>}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                          {q.toString()} {p.unit}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-500">
                          {p.minStock}
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-slate-500 font-mono">
                          {s?.nearestExpiryDate || '—'}
                        </td>
                        <td className="py-2.5 text-right">
                          <MoneyText value={valCup.toString()} currency="CUP" />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Movements Ledger */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h2 className="text-base font-semibold mb-3">Historial de movimientos ({movements.length})</h2>
            {movements.length === 0 ? (
              <p className="text-xs text-slate-500">Aún no se registran movimientos.</p>
            ) : (
              <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                {movements.slice(0, 40).map((m) => {
                  const delta = d(m.quantityDelta);
                  return (
                    <div key={m.id} className="border-b border-slate-100 dark:border-slate-800 pb-2 text-xs">
                      <div className="flex justify-between font-medium">
                        <span>{prodMap.get(m.productId)?.name ?? 'Producto'}</span>
                        <span className={`font-mono tabular-nums ${delta.gte(0) ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                          {delta.gte(0) ? '+' : ''}{m.quantityDelta} (saldo: {m.balanceAfter})
                        </span>
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        {MOVEMENT_LABELS[m.type]} · {m.reason} · {new Date(m.movedAt).toLocaleString(locale)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      <ModalDialog open={movOpen} onClose={() => setMovOpen(false)} title="Registrar movimiento de inventario" maxWidth="sm">
        <form onSubmit={handleRegisterMovement} className="space-y-3">
          <div>
            <FieldLabel label="Producto" required />
            <select value={selProdId} onChange={(e) => setSelProdId(e.target.value)} className={inputClass} required>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.unit})</option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel label="Tipo de movimiento" required />
            <select value={movType} onChange={(e) => setMovType(e.target.value as StockMovementType)} className={inputClass}>
              <option value="adjustment_in">Ajuste positivo (+)</option>
              <option value="adjustment_out">Ajuste negativo (-)</option>
              <option value="shrinkage">Merma / daño (-)</option>
              <option value="return_in">Devolución de cliente (+)</option>
            </select>
          </div>
          <div>
            <FieldLabel label="Cantidad" required />
            <input type="number" step="0.01" min="0.01" value={qty} onChange={(e) => setQty(e.target.value)} className={`${inputClass} font-mono tabular-nums`} required />
          </div>
          <div>
            <FieldLabel label="Motivo" required />
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ej. Conteo físico / vencimiento" className={inputClass} required />
          </div>
          <div>
            <FieldLabel label="Fecha de vencimiento (opcional)" />
            <input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} className={inputClass} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setMovOpen(false)} className={secondaryBtnClass}>Cancelar</button>
            <button type="submit" className={primaryBtnClass}>Registrar</button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};
