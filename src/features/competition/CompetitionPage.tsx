import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import {
  ActiveRatesMap,
  ALL_UNITS,
  compareWithCompetitor,
  CurrencyCode,
  d,
  UnitCode,
} from '../../core/business-engine';
import {
  ComboEntity,
  CompetitorEntity,
  CompetitorPriceEntity,
  ProductEntity,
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

export const CompetitionPage: React.FC = () => {
  const { useCases, settings, notifyDataChanged, dataRevision } = useServices();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [competitors, setCompetitors] = useState<CompetitorEntity[]>([]);
  const [prices, setPrices] = useState<CompetitorPriceEntity[]>([]);
  const [products, setProducts] = useState<ProductEntity[]>([]);
  const [combos, setCombos] = useState<ComboEntity[]>([]);
  const [rates, setRates] = useState<ActiveRatesMap | null>(null);

  const [compModal, setCompModal] = useState(false);
  const [compName, setCompName] = useState('');
  const [compLoc, setCompLoc] = useState('');

  const [priceModal, setPriceModal] = useState(false);
  const [selCompId, setSelCompId] = useState('');
  const [targetType, setTargetType] = useState<'product' | 'combo'>('product');
  const [targetId, setTargetId] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('CUP');
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState<UnitCode>('unit');
  const [observedAt, setObservedAt] = useState(() => new Date().toISOString().slice(0, 10));

  const load = async () => {
    setLoading(true);
    const [comps, cp, prods, cbData, activeRates] = await Promise.all([
      useCases.listCompetitors(),
      useCases.listCompetitorPrices(),
      useCases.listProducts(),
      useCases.listCombos(),
      useCases.getActiveRates(),
    ]);
    setCompetitors(comps);
    setPrices(cp);
    setProducts(prods);
    setCombos(cbData.combos);
    setRates(activeRates);
    if (!selCompId && comps.length > 0) setSelCompId(comps[0].id);
    if (!targetId && prods.length > 0) setTargetId(prods[0].id);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, [dataRevision]);

  const compMap = useMemo(() => new Map(competitors.map((c) => [c.id, c.name])), [competitors]);
  const prodMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const comboMap = useMemo(() => new Map(combos.map((c) => [c.id, c])), [combos]);

  const handleSaveCompetitor = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const c = await useCases.saveCompetitor({ name: compName, location: compLoc });
      setCompName('');
      setCompLoc('');
      setCompModal(false);
      setSelCompId(c.id);
      notifyDataChanged();
      await load();
      showToast('Competidor registrado.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const handleSavePrice = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await useCases.addCompetitorPrice({
        competitorId: selCompId,
        productId: targetType === 'product' ? targetId : undefined,
        comboId: targetType === 'combo' ? targetId : undefined,
        currency,
        price,
        quantity,
        unit,
        observedAt: new Date(observedAt).toISOString(),
      });
      setPrice('');
      setPriceModal(false);
      notifyDataChanged();
      await load();
      showToast('Referencia de competencia guardada.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error guardando referencia', 'error');
    }
  };

  if (loading || !rates) return <LoadingState label="Cargando análisis de competencia..." />;
  const maxAgeDays = settings?.competitorMaxAgeDays ?? 15;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Competencia y referencias"
        description={`Compara tus costos y precios contra competidores. Las referencias mayores a ${maxAgeDays} días generan alerta automática.`}
        actions={
          <>
            <button type="button" onClick={() => setCompModal(true)} className={secondaryBtnClass}>
              <Plus className="w-4 h-4" />
              Nuevo competidor
            </button>
            <button
              type="button"
              onClick={() => setPriceModal(true)}
              disabled={competitors.length === 0 || (products.length === 0 && combos.length === 0)}
              className={primaryBtnClass}
            >
              <Plus className="w-4 h-4" />
              Registrar precio
            </button>
          </>
        }
      />

      {prices.length === 0 ? (
        <EmptyState
          title="Sin referencias de competencia"
          description="Registra competidores y sus precios para calcular el ahorro real del cliente y comparar márgenes."
          actionLabel={competitors.length === 0 ? 'Agregar primer competidor' : 'Registrar primera referencia'}
          onAction={() => (competitors.length === 0 ? setCompModal(true) : setPriceModal(true))}
        />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-3 px-4">Artículo</th>
                <th className="py-3 px-3">Competidor</th>
                <th className="py-3 px-3 text-right">Ref. competencia</th>
                <th className="py-3 px-3 text-right">Nuestro precio</th>
                <th className="py-3 px-3 text-right">Diferencia / ahorro</th>
                <th className="py-3 px-3">Antigüedad</th>
                <th className="py-3 px-4 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {prices.map((cp) => {
                const prod = cp.productId ? prodMap.get(cp.productId) : undefined;
                const combo = cp.comboId ? comboMap.get(cp.comboId) : undefined;
                const itemName = prod?.name ?? combo?.name ?? 'Eliminado';
                const ownUnit: UnitCode = prod?.unit ?? 'unit';
                const ownCostCup = prod
                  ? d(prod.replacementCostUsd).times(rates.USD)
                  : d(combo?.costCup ?? 0);
                const ownPriceCup = prod?.priceCup ?? combo?.priceCup ?? '0';

                let cmp = null;
                try {
                  cmp = compareWithCompetitor({
                    competitorPrice: cp.price,
                    competitorCurrency: cp.currency,
                    competitorQuantity: cp.quantity,
                    competitorUnit: cp.unit,
                    observedAt: cp.observedAt,
                    maxAgeDays,
                    ownProductUnit: ownUnit,
                    ownCostCupPerUnit: ownCostCup,
                    ownSellingPriceCupPerUnit: ownPriceCup,
                    rates,
                  });
                } catch {
                  cmp = null;
                }

                return (
                  <tr key={cp.id}>
                    <td className="py-3 px-4 font-medium">{itemName}</td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-400">
                      {compMap.get(cp.competitorId) ?? 'Competidor'}
                    </td>
                    <td className="py-3 px-3 text-right">
                      {cmp ? (
                        <MoneyText value={cmp.competitorUnitCostCup.toString()} currency="CUP" />
                      ) : (
                        <MoneyText value={cp.price} currency={cp.currency} />
                      )}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <MoneyText value={ownPriceCup} currency="CUP" />
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono tabular-nums ${
                        cmp?.isCheaperThanCompetitor
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {cmp
                        ? `${cmp.savingsCup.gte(0) ? '+' : ''}${cmp.savingsCup.toFixed(2)} CUP (${cmp.savingsPct.toFixed(1)}%)`
                        : 'Unidades incompatibles'}
                    </td>
                    <td className="py-3 px-3 text-xs">
                      {cmp?.isStale ? (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                          {cmp.ageDays} días (desactualizada)
                        </span>
                      ) : (
                        <span className="text-slate-500">{cmp?.ageDays ?? 0} días</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          await useCases.deleteCompetitorPrice(cp.id);
                          notifyDataChanged();
                          await load();
                        }}
                        className="p-1.5 text-slate-500 hover:text-red-600 rounded"
                        aria-label="Eliminar referencia"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ModalDialog open={compModal} onClose={() => setCompModal(false)} title="Nuevo competidor" maxWidth="sm">
        <form onSubmit={handleSaveCompetitor} className="space-y-3">
          <div>
            <FieldLabel label="Nombre del competidor / comercio" required />
            <input value={compName} onChange={(e) => setCompName(e.target.value)} className={inputClass} required />
          </div>
          <div>
            <FieldLabel label="Ubicación" />
            <input value={compLoc} onChange={(e) => setCompLoc(e.target.value)} className={inputClass} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCompModal(false)} className={secondaryBtnClass}>Cancelar</button>
            <button type="submit" className={primaryBtnClass}>Guardar</button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog open={priceModal} onClose={() => setPriceModal(false)} title="Registrar precio de competencia" maxWidth="md">
        <form onSubmit={handleSavePrice} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <FieldLabel label="Competidor" required />
              <select value={selCompId} onChange={(e) => setSelCompId(e.target.value)} className={inputClass} required>
                {competitors.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel label="Tipo de referencia" />
              <select
                value={targetType}
                onChange={(e) => {
                  const next = e.target.value as 'product' | 'combo';
                  setTargetType(next);
                  setTargetId(next === 'product' ? products[0]?.id ?? '' : combos[0]?.id ?? '');
                }}
                className={inputClass}
              >
                <option value="product">Producto</option>
                <option value="combo">Combo</option>
              </select>
            </div>
          </div>

          <div>
            <FieldLabel label={targetType === 'product' ? 'Producto' : 'Combo'} required />
            <select value={targetId} onChange={(e) => setTargetId(e.target.value)} className={inputClass} required>
              {(targetType === 'product' ? products : combos).map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <FieldLabel label="Precio" required />
              <input type="number" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className={inputClass} required />
            </div>
            <div>
              <FieldLabel label="Moneda" />
              <select value={currency} onChange={(e) => setCurrency(e.target.value as CurrencyCode)} className={inputClass}>
                <option value="CUP">CUP</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="USDT">USDT</option>
              </select>
            </div>
            <div>
              <FieldLabel label="Cantidad" required />
              <input type="number" step="0.01" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={inputClass} required />
            </div>
            <div>
              <FieldLabel label="Unidad" />
              <select value={unit} onChange={(e) => setUnit(e.target.value as UnitCode)} className={inputClass}>
                {ALL_UNITS.map((u) => (
                  <option key={u.code} value={u.code}>{u.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <FieldLabel label="Fecha de observación" required />
            <input type="date" value={observedAt} onChange={(e) => setObservedAt(e.target.value)} className={inputClass} required />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPriceModal(false)} className={secondaryBtnClass}>Cancelar</button>
            <button type="submit" className={primaryBtnClass}>Guardar referencia</button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};
