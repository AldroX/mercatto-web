import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Edit3, Plus, Share2, Trash2 } from 'lucide-react';
import Decimal from 'decimal.js';
import {
  ActiveRatesMap,
  computeFourCurrencyPrices,
  computePricingMetrics,
  convertQuantity,
  CurrencyCode,
  d,
  formatMoney,
  getCompatibleUnits,
  UnitCode,
} from '../../core/business-engine';
import {
  ComboEntity,
  ComboItemEntity,
  CompetitorPriceEntity,
  ProductEntity,
  StockEntity,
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

interface DraftComboItem {
  productId: string;
  quantity: string;
  unit: UnitCode;
}

export const CombosPage: React.FC = () => {
  const { useCases, settings, notifyDataChanged, dataRevision } = useServices();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [combos, setCombos] = useState<ComboEntity[]>([]);
  const [comboItems, setComboItems] = useState<ComboItemEntity[]>([]);
  const [products, setProducts] = useState<ProductEntity[]>([]);
  const [stocks, setStocks] = useState<StockEntity[]>([]);
  const [compPrices, setCompPrices] = useState<CompetitorPriceEntity[]>([]);
  const [rates, setRates] = useState<ActiveRatesMap | null>(null);

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ComboEntity | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [targetProfitPct, setTargetProfitPct] = useState(settings?.defaultComboProfitPct ?? '28');
  const [isManualPrice, setIsManualPrice] = useState(false);
  const [manualCurrency, setManualCurrency] = useState<CurrencyCode>('CUP');
  const [manualAmount, setManualAmount] = useState('');
  const [items, setItems] = useState<DraftComboItem[]>([]);

  const load = async () => {
    setLoading(true);
    const [cb, prods, st, cp, activeRates] = await Promise.all([
      useCases.listCombos(false),
      useCases.listProducts(),
      useCases.listStocks(),
      useCases.listCompetitorPrices(),
      useCases.getActiveRates(),
    ]);
    setCombos(cb.combos);
    setComboItems(cb.items);
    setProducts(prods);
    setStocks(st);
    setCompPrices(cp);
    setRates(activeRates);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, [dataRevision]);

  const prodMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const stockMap = useMemo(() => new Map(stocks.map((s) => [s.productId, s])), [stocks]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setTargetProfitPct(settings?.defaultComboProfitPct ?? '28');
    setIsManualPrice(false);
    setManualCurrency('CUP');
    setManualAmount('');
    const first = products[0];
    setItems(first ? [{ productId: first.id, quantity: '1', unit: first.unit }] : []);
    setOpen(true);
  };

  const openEdit = (combo: ComboEntity) => {
    setEditing(combo);
    setName(combo.name);
    setDescription(combo.description ?? '');
    setTargetProfitPct(combo.targetProfitPct);
    setIsManualPrice(combo.isManualPrice);
    setManualCurrency(combo.manualPriceCurrency ?? 'CUP');
    setManualAmount(combo.manualPriceAmount ?? combo.priceCup);
    const cItems = comboItems.filter((ci) => ci.comboId === combo.id);
    setItems(cItems.map((ci) => ({ productId: ci.productId, quantity: ci.quantity, unit: ci.unit })));
    setOpen(true);
  };

  const preview = useMemo(() => {
    if (!rates || !settings) return null;
    try {
      let costUsd = new Decimal(0);
      for (const it of items) {
        const p = prodMap.get(it.productId);
        if (!p) continue;
        const qtyInProd = convertQuantity(it.quantity || '0', it.unit, p.unit);
        costUsd = costUsd.plus(qtyInProd.times(d(p.replacementCostUsd)));
      }
      return computeFourCurrencyPrices({
        costUsd,
        targetProfitPct: targetProfitPct || '0',
        mode: settings.profitMode,
        minProfitPct: settings.minComboProfitPct,
        rates,
        cupUsdSurcharge: settings.cupUsdSurcharge,
        roundingRules: settings.roundingRules,
        manualPrice: isManualPrice && manualAmount ? { currency: manualCurrency, amount: manualAmount } : null,
      });
    } catch {
      return null;
    }
  }, [items, prodMap, rates, settings, targetProfitPct, isManualPrice, manualCurrency, manualAmount]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await useCases.saveCombo({
        id: editing?.id,
        name,
        description,
        targetProfitPct,
        isManualPrice,
        manualPriceCurrency: isManualPrice ? manualCurrency : undefined,
        manualPriceAmount: isManualPrice ? manualAmount : undefined,
        items,
      });
      setOpen(false);
      notifyDataChanged();
      await load();
      showToast(editing ? 'Combo actualizado.' : 'Combo creado correctamente.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error guardando combo', 'error');
    }
  };

  const copyWhatsAppQuote = async (combo: ComboEntity) => {
    const locale = settings?.locale ?? 'es-ES';
    const cItems = comboItems.filter((ci) => ci.comboId === combo.id);
    const lines = cItems.map((ci) => `• ${ci.quantity} ${ci.unit} de ${prodMap.get(ci.productId)?.name ?? 'Producto'}`);
    const text = [
      `*${combo.name}*`,
      ...lines,
      '',
      `Precios disponibles:`,
      `• CUP: ${formatMoney(combo.priceCup, 'CUP', { locale })}`,
      `• USD: ${formatMoney(combo.priceUsd, 'USD', { locale })}`,
      `• EUR: ${formatMoney(combo.priceEur, 'EUR', { locale })}`,
      `• USDT: ${formatMoney(combo.priceUsdt, 'USDT', { locale })}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      showToast('Cotización para WhatsApp copiada al portapapeles.', 'success');
    } catch {
      showToast('No se pudo acceder al portapapeles.', 'warning');
    }
  };

  if (loading || !rates) return <LoadingState label="Cargando combos..." />;
  const locale = settings?.locale ?? 'es-ES';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Combos y rentabilidad"
        description="Arma paquetes con productos compatibles, evalúa ganancia real tras redondeo, disponibilidad de stock y genera cotizaciones para WhatsApp."
        actions={
          <button type="button" onClick={openCreate} disabled={products.length === 0} className={primaryBtnClass}>
            <Plus className="w-4 h-4" />
            Nuevo combo
          </button>
        }
      />

      {products.length === 0 ? (
        <EmptyState
          title="Agrega productos primero"
          description="Necesitas al menos un producto en el catálogo para crear combos."
        />
      ) : combos.length === 0 ? (
        <EmptyState
          title="Sin combos configurados"
          description="Combina productos con ganancia objetivo inicial del 28% y compara frente a productos individuales o competencia."
          actionLabel="Crear primer combo"
          onAction={openCreate}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {combos.map((combo) => {
            const cItems = comboItems.filter((ci) => ci.comboId === combo.id);
            const metricsCup = computePricingMetrics(combo.costCup, combo.priceCup);

            // Calculate how many full combos can be assembled from current stock
            let buildableUnits = Infinity;
            let individualSumCup = new Decimal(0);
            for (const ci of cItems) {
              const p = prodMap.get(ci.productId);
              if (!p) {
                buildableUnits = 0;
                continue;
              }
              const stockQty = d(stockMap.get(p.id)?.quantityOnHand ?? 0);
              const reqInProdUnit = convertQuantity(ci.quantity, ci.unit, p.unit);
              if (reqInProdUnit.gt(0)) {
                const possible = stockQty.div(reqInProdUnit).floor().toNumber();
                buildableUnits = Math.min(buildableUnits, possible);
                individualSumCup = individualSumCup.plus(reqInProdUnit.times(d(p.priceCup)));
              }
            }
            if (buildableUnits === Infinity) buildableUnits = 0;

            const customerSavingsVsIndividual = individualSumCup.minus(d(combo.priceCup));
            const compRef = compPrices.find((cp) => cp.comboId === combo.id);

            return (
              <div key={combo.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">{combo.name}</h2>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Disponibles: <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{buildableUnits}</span> combos ·{' '}
                      {combo.isManualPrice ? 'Precio manual' : `Objetivo +${combo.targetProfitPct}%`}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => copyWhatsAppQuote(combo)}
                      className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Copiar cotización WhatsApp"
                      aria-label="Copiar cotización WhatsApp"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await useCases.duplicateCombo(combo.id);
                        notifyDataChanged();
                        await load();
                        showToast('Combo duplicado.', 'success');
                      }}
                      className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Duplicar combo"
                      aria-label="Duplicar combo"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(combo)}
                      className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Editar combo"
                      aria-label="Editar combo"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Component breakdown */}
                <div className="border-t border-b border-slate-100 dark:border-slate-800 py-3 space-y-1 text-xs">
                  {cItems.map((ci) => {
                    const p = prodMap.get(ci.productId);
                    return (
                      <div key={ci.id} className="flex justify-between text-slate-600 dark:text-slate-300">
                        <span>{p?.name ?? 'Producto'} ({ci.quantity} {ci.unit})</span>
                        <span className="font-mono tabular-nums">
                          {p ? formatMoney(convertQuantity(ci.quantity, ci.unit, p.unit).times(d(p.replacementCostUsd)).toString(), 'USD', { locale }) : '—'}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* 4 currencies & real profit metrics */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums">
                  <div>
                    <div className="text-slate-500 font-sans">CUP</div>
                    <div className="font-semibold text-sm"><MoneyText value={combo.priceCup} currency="CUP" /></div>
                  </div>
                  <div>
                    <div className="text-slate-500 font-sans">USD</div>
                    <div className="font-semibold text-sm"><MoneyText value={combo.priceUsd} currency="USD" /></div>
                  </div>
                  <div>
                    <div className="text-slate-500 font-sans">EUR</div>
                    <div className="font-semibold text-sm"><MoneyText value={combo.priceEur} currency="EUR" /></div>
                  </div>
                  <div>
                    <div className="text-slate-500 font-sans">USDT</div>
                    <div className="font-semibold text-sm"><MoneyText value={combo.priceUsdt} currency="USDT" /></div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <div>
                    Costo: <MoneyText value={combo.costCup} currency="CUP" /> · Ganancia real:{' '}
                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      <MoneyText value={metricsCup.profit.toString()} currency="CUP" /> ({metricsCup.markupPct.toFixed(1)}% markup · {metricsCup.marginPct.toFixed(1)}% margen)
                    </span>
                  </div>
                  {customerSavingsVsIndividual.gt(0) && (
                    <div className="text-emerald-700 dark:text-emerald-400 font-medium">
                      Ahorro vs compra individual: <MoneyText value={customerSavingsVsIndividual.toString()} currency="CUP" />
                    </div>
                  )}
                  {compRef && (
                    <div className="text-slate-500">
                      Ref. competencia: <MoneyText value={compRef.price} currency={compRef.currency} />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Combo Modal */}
      <ModalDialog open={open} onClose={() => setOpen(false)} title={editing ? 'Editar combo' : 'Nuevo combo'} maxWidth="lg">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel label="Nombre del combo" required />
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} required />
            </div>
            <div>
              <FieldLabel label="Ganancia objetivo (%)" required />
              <input
                type="number"
                step="0.01"
                value={targetProfitPct}
                onChange={(e) => setTargetProfitPct(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
                required
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Componentes del combo</span>
              <button
                type="button"
                onClick={() => {
                  const p = products[0];
                  if (p) setItems((prev) => [...prev, { productId: p.id, quantity: '1', unit: p.unit }]);
                }}
                className={secondaryBtnClass}
              >
                <Plus className="w-3.5 h-3.5" /> Agregar producto
              </button>
            </div>
            {items.map((it, idx) => {
              const p = prodMap.get(it.productId);
              const compatUnits = p ? getCompatibleUnits(p.unit) : [];
              return (
                <div key={idx} className="grid grid-cols-12 gap-2 items-end">
                  <div className="col-span-6">
                    <select
                      value={it.productId}
                      onChange={(e) => {
                        const np = prodMap.get(e.target.value);
                        setItems((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, productId: e.target.value, unit: np?.unit ?? 'unit' } : row
                          )
                        );
                      }}
                      className={inputClass}
                    >
                      {products.map((prod) => (
                        <option key={prod.id} value={prod.id}>{prod.name} ({prod.unit})</option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-3">
                    <input
                      type="number"
                      step="0.01"
                      min="0.001"
                      value={it.quantity}
                      onChange={(e) =>
                        setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, quantity: e.target.value } : row)))
                      }
                      className={`${inputClass} font-mono tabular-nums`}
                      required
                    />
                  </div>
                  <div className="col-span-2">
                    <select
                      value={it.unit}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, unit: e.target.value as UnitCode } : row))
                        )
                      }
                      className={inputClass}
                    >
                      {compatUnits.map((u) => (
                        <option key={u.code} value={u.code}>{u.shortLabel}</option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-1 flex justify-end">
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-2 text-red-600 hover:bg-red-50 rounded"
                        aria-label="Quitar componente"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={isManualPrice} onChange={(e) => setIsManualPrice(e.target.checked)} />
            <span>Establecer precio manual (protegido ante cambios de tasa)</span>
          </label>

          {isManualPrice && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel label="Moneda" />
                <select value={manualCurrency} onChange={(e) => setManualCurrency(e.target.value as CurrencyCode)} className={inputClass}>
                  <option value="CUP">CUP</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                  <option value="USDT">USDT</option>
                </select>
              </div>
              <div>
                <FieldLabel label="Precio manual" />
                <input type="number" step="0.01" value={manualAmount} onChange={(e) => setManualAmount(e.target.value)} className={inputClass} />
              </div>
            </div>
          )}

          {preview && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-xs space-y-1">
              <div className="font-medium">
                Costo total: {formatMoney(preview.costCup.toString(), 'CUP', { locale })} · Ganancia real tras redondeo:{' '}
                {preview.metricsByCurrency.CUP.markupPct.toFixed(1)}% markup ({preview.metricsByCurrency.CUP.marginPct.toFixed(1)}% margen)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums">
                <div>CUP: {formatMoney(preview.roundedPrices.CUP.toString(), 'CUP', { locale })}</div>
                <div>USD: {formatMoney(preview.roundedPrices.USD.toString(), 'USD', { locale })}</div>
                <div>EUR: {formatMoney(preview.roundedPrices.EUR.toString(), 'EUR', { locale })}</div>
                <div>USDT: {formatMoney(preview.roundedPrices.USDT.toString(), 'USDT', { locale })}</div>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className={secondaryBtnClass}>Cancelar</button>
            <button type="submit" className={primaryBtnClass}>Guardar combo</button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};
