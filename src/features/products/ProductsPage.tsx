import React, { useEffect, useMemo, useState } from 'react';
import { Archive, Edit3, FolderPlus, History, Plus, Search } from 'lucide-react';
import {
  ActiveRatesMap,
  ALL_UNITS,
  computeFourCurrencyPrices,
  CurrencyCode,
  d,
  formatMoney,
  UnitCode,
} from '../../core/business-engine';
import {
  CategoryEntity,
  CostBaseStrategy,
  ProductEntity,
  PurchasePriceEntity,
  StockEntity,
  StoreEntity,
} from '../../core/database/entities';
import { useServices } from '../../core/di/ServiceContext';
import { BlobImage } from '../../shared/components/BlobImage';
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

export const ProductsPage: React.FC = () => {
  const { useCases, settings, notifyDataChanged, dataRevision } = useServices();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<ProductEntity[]>([]);
  const [categories, setCategories] = useState<CategoryEntity[]>([]);
  const [stocks, setStocks] = useState<StockEntity[]>([]);
  const [stores, setStores] = useState<StoreEntity[]>([]);
  const [rates, setRates] = useState<ActiveRatesMap | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [conditionFilter, setConditionFilter] = useState<'all' | 'basic' | 'manual' | 'low_stock'>('all');

  // Product Form Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProductEntity | null>(null);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [unit, setUnit] = useState<UnitCode>('unit');
  const [isBasicProduct, setIsBasicProduct] = useState(false);
  const [costStrategy, setCostStrategy] = useState<CostBaseStrategy>('latest');
  const [manualCostUsd, setManualCostUsd] = useState('1');
  const [targetProfitPct, setTargetProfitPct] = useState(settings?.defaultProductProfitPct ?? '25');
  const [isManualPrice, setIsManualPrice] = useState(false);
  const [manualPriceCurrency, setManualPriceCurrency] = useState<CurrencyCode>('CUP');
  const [manualPriceAmount, setManualPriceAmount] = useState('');
  const [minStock, setMinStock] = useState('5');
  const [initialStock, setInitialStock] = useState('0');
  const [notes, setNotes] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  // Category Modal
  const [catOpen, setCatOpen] = useState(false);
  const [catName, setCatName] = useState('');

  // History & Price Observation Modal
  const [historyProduct, setHistoryProduct] = useState<ProductEntity | null>(null);
  const [historyLogs, setHistoryLogs] = useState<PurchasePriceEntity[]>([]);
  const [obsPrice, setObsPrice] = useState('');
  const [obsCurr, setObsCurr] = useState<CurrencyCode>('CUP');
  const [obsPres, setObsPres] = useState<'unit' | 'package'>('unit');
  const [obsQty, setObsQty] = useState('1');
  const [obsPerPkg, setObsPerPkg] = useState('1');
  const [obsUnit, setObsUnit] = useState<UnitCode>('unit');
  const [obsNet, setObsNet] = useState('1');
  const [obsStoreId, setObsStoreId] = useState('');

  const loadData = async () => {
    setLoading(true);
    const [prods, cats, stockList, storeList, activeRates] = await Promise.all([
      useCases.listProducts(false),
      useCases.listCategories(),
      useCases.listStocks(),
      useCases.listStores(),
      useCases.getActiveRates(),
    ]);
    setProducts(prods);
    setCategories(cats);
    setStocks(stockList);
    setStores(storeList);
    setRates(activeRates);
    if (!categoryId && cats.length > 0) setCategoryId(cats[0].id);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, [dataRevision]);

  const stockMap = useMemo(() => new Map(stocks.map((s) => [s.productId, s])), [stocks]);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q) && !(p.sku ?? '').toLowerCase().includes(q)) {
        return false;
      }
      if (categoryFilter !== 'all' && p.categoryId !== categoryFilter) return false;
      if (conditionFilter === 'basic' && !p.isBasicProduct) return false;
      if (conditionFilter === 'manual' && !p.isManualPrice) return false;
      if (conditionFilter === 'low_stock') {
        const s = stockMap.get(p.id);
        if (d(s?.quantityOnHand ?? 0).gt(d(p.minStock))) return false;
      }
      return true;
    });
  }, [products, search, categoryFilter, conditionFilter, stockMap]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setSku('');
    setCategoryId(categories[0]?.id ?? '');
    setUnit('unit');
    setIsBasicProduct(false);
    setCostStrategy('latest');
    setManualCostUsd('1');
    setTargetProfitPct(settings?.defaultProductProfitPct ?? '25');
    setIsManualPrice(false);
    setManualPriceCurrency('CUP');
    setManualPriceAmount('');
    setMinStock('5');
    setInitialStock('0');
    setNotes('');
    setImageFile(null);
    setFormOpen(true);
  };

  const openEdit = (p: ProductEntity) => {
    setEditing(p);
    setName(p.name);
    setSku(p.sku ?? '');
    setCategoryId(p.categoryId);
    setUnit(p.unit);
    setIsBasicProduct(p.isBasicProduct);
    setCostStrategy(p.costStrategy);
    setManualCostUsd(p.manualCostUsd);
    setTargetProfitPct(p.targetProfitPct);
    setIsManualPrice(p.isManualPrice);
    setManualPriceCurrency(p.manualPriceCurrency ?? 'CUP');
    setManualPriceAmount(p.manualPriceAmount ?? p.priceCup);
    setMinStock(p.minStock);
    setInitialStock('0');
    setNotes(p.notes ?? '');
    setImageFile(null);
    setFormOpen(true);
  };

  const previewPricing = useMemo(() => {
    if (!rates || !settings) return null;
    try {
      const costUsd = editing ? (costStrategy === 'manual' ? manualCostUsd : editing.replacementCostUsd) : manualCostUsd;
      return computeFourCurrencyPrices({
        costUsd: costUsd || '0',
        targetProfitPct: targetProfitPct || '0',
        mode: settings.profitMode,
        minProfitPct: settings.minProductProfitPct,
        rates,
        cupUsdSurcharge: settings.cupUsdSurcharge,
        roundingRules: settings.roundingRules,
        manualPrice:
          isManualPrice && manualPriceAmount
            ? { currency: manualPriceCurrency, amount: manualPriceAmount }
            : null,
      });
    } catch {
      return null;
    }
  }, [rates, settings, editing, costStrategy, manualCostUsd, targetProfitPct, isManualPrice, manualPriceCurrency, manualPriceAmount]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await useCases.saveProduct({
        id: editing?.id,
        name,
        sku,
        categoryId,
        unit,
        isBasicProduct,
        costStrategy,
        manualCostUsd,
        targetProfitPct,
        isManualPrice,
        manualPriceCurrency: isManualPrice ? manualPriceCurrency : undefined,
        manualPriceAmount: isManualPrice ? manualPriceAmount : undefined,
        minStock,
        initialStock: editing ? undefined : initialStock,
        imageFile,
        notes,
      });
      setFormOpen(false);
      notifyDataChanged();
      await loadData();
      showToast(editing ? 'Producto actualizado.' : 'Producto registrado correctamente.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error guardando producto', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openHistory = async (p: ProductEntity) => {
    setHistoryProduct(p);
    setObsUnit(p.unit);
    const logs = await useCases.listPurchasePrices(p.id);
    setHistoryLogs(logs);
  };

  const handleAddObservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!historyProduct) return;
    try {
      await useCases.recordPurchasePriceObservation({
        productId: historyProduct.id,
        storeId: obsStoreId || undefined,
        currency: obsCurr,
        presentation: obsPres,
        quantity: obsQty,
        unitsPerPackage: obsPerPkg,
        itemUnit: obsUnit,
        netContentPerItem: obsNet,
        totalPrice: obsPrice,
        observedAt: new Date().toISOString(),
      });
      setObsPrice('');
      const logs = await useCases.listPurchasePrices(historyProduct.id);
      setHistoryLogs(logs);
      notifyDataChanged();
      await loadData();
      showToast('Observación de precio registrada y costo actualizado según estrategia.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error registrando observación', 'error');
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await useCases.saveCategory({ name: catName });
      setCatName('');
      setCatOpen(false);
      await loadData();
      setCategoryId(created.id);
      showToast('Categoría creada.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error creando categoría', 'error');
    }
  };

  if (loading || !rates) return <LoadingState label="Cargando catálogo de productos..." />;

  const locale = settings?.locale ?? 'es-ES';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Catálogo de productos"
        description="Administra costos históricos y de reposición, imágenes comprimidas, precios en 4 monedas y observaciones de comercios."
        actions={
          <>
            <button type="button" onClick={() => setCatOpen(true)} className={secondaryBtnClass}>
              <FolderPlus className="w-4 h-4" />
              Nueva categoría
            </button>
            <button type="button" onClick={openCreate} className={primaryBtnClass}>
              <Plus className="w-4 h-4" />
              Nuevo producto
            </button>
          </>
        }
      />

      {/* Search & Filters */}
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre o SKU..."
            className={`${inputClass} pl-9`}
            aria-label="Buscar productos"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
            aria-label="Filtrar por categoría"
          >
            <option value="all">Todas las categorías</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(
              [
                ['all', 'Todos'],
                ['basic', 'Básicos'],
                ['manual', 'Precio manual'],
                ['low_stock', 'Stock bajo'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setConditionFilter(key)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  conditionFilter === key
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filteredProducts.length === 0 ? (
        <EmptyState
          title="Sin productos registrados"
          description="Crea tu primer producto para calcular precios automáticos en CUP, USD, EUR y USDT."
          actionLabel="Registrar primer producto"
          onAction={openCreate}
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <th className="py-3 px-4">Producto</th>
                  <th className="py-3 px-3 text-right">Costo rep. (USD)</th>
                  <th className="py-3 px-3 text-right">CUP</th>
                  <th className="py-3 px-3 text-right">USD</th>
                  <th className="py-3 px-3 text-right">EUR</th>
                  <th className="py-3 px-3 text-right">USDT</th>
                  <th className="py-3 px-3 text-right">Stock</th>
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredProducts.map((p) => {
                  const stock = stockMap.get(p.id);
                  const qty = d(stock?.quantityOnHand ?? 0);
                  const isLow = qty.lte(d(p.minStock));
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <BlobImage imageId={p.imageId} alt={p.name} className="w-10 h-10 rounded-lg" />
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {p.name}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {catMap.get(p.categoryId) ?? 'Sin categoría'} · {p.unit}
                              {p.isBasicProduct ? ' · Básico' : ''}
                              {p.isManualPrice ? ' · Precio manual' : ` · +${p.targetProfitPct}%`}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <MoneyText value={p.replacementCostUsd} currency="USD" />
                      </td>
                      <td className="py-3 px-3 text-right font-semibold">
                        <MoneyText value={p.priceCup} currency="CUP" />
                      </td>
                      <td className="py-3 px-3 text-right">
                        <MoneyText value={p.priceUsd} currency="USD" />
                      </td>
                      <td className="py-3 px-3 text-right">
                        <MoneyText value={p.priceEur} currency="EUR" />
                      </td>
                      <td className="py-3 px-3 text-right">
                        <MoneyText value={p.priceUsdt} currency="USDT" />
                      </td>
                      <td className={`py-3 px-3 text-right font-mono tabular-nums ${isLow ? 'text-amber-700 dark:text-amber-400 font-semibold' : ''}`}>
                        {qty.toString()} {p.unit}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openHistory(p)}
                            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            title="Historial y observación de precios"
                            aria-label={`Historial de ${p.name}`}
                          >
                            <History className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            title="Editar producto"
                            aria-label={`Editar ${p.name}`}
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await useCases.archiveProduct(p.id, true);
                              notifyDataChanged();
                              showToast('Producto archivado (historial preservado).', 'info');
                            }}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                            title="Archivar producto"
                            aria-label={`Archivar ${p.name}`}
                          >
                            <Archive className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List (no forced horizontal scroll) */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {filteredProducts.map((p) => {
              const stock = stockMap.get(p.id);
              return (
                <div
                  key={p.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
                >
                  <div className="flex items-start gap-3">
                    <BlobImage imageId={p.imageId} alt={p.name} className="w-12 h-12 rounded-lg" />
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold truncate">{p.name}</div>
                      <div className="text-xs text-slate-500">
                        {catMap.get(p.categoryId)} · Stock: <span className="font-mono">{stock?.quantityOnHand ?? '0'} {p.unit}</span>
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div>CUP: <MoneyText value={p.priceCup} currency="CUP" className="font-semibold" /></div>
                    <div>USD: <MoneyText value={p.priceUsd} currency="USD" /></div>
                    <div>EUR: <MoneyText value={p.priceEur} currency="EUR" /></div>
                    <div>USDT: <MoneyText value={p.priceUsdt} currency="USDT" /></div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => openHistory(p)} className={secondaryBtnClass}>
                      Historial
                    </button>
                    <button type="button" onClick={() => openEdit(p)} className={primaryBtnClass}>
                      Editar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Product Create / Edit Modal */}
      <ModalDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Editar producto' : 'Nuevo producto'}
        subtitle="Los precios se calculan en Decimal exacto según la tasa vigente."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel htmlFor="prod-name" label="Nombre" required />
              <input id="prod-name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} required />
            </div>
            <div>
              <FieldLabel htmlFor="prod-sku" label="SKU / Código" />
              <input id="prod-sku" value={sku} onChange={(e) => setSku(e.target.value)} className={inputClass} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <FieldLabel htmlFor="prod-cat" label="Categoría" required />
              <select id="prod-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={inputClass} required>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel htmlFor="prod-unit" label="Unidad base" required />
              <select id="prod-unit" value={unit} onChange={(e) => setUnit(e.target.value as UnitCode)} className={inputClass}>
                {ALL_UNITS.map((u) => (
                  <option key={u.code} value={u.code}>{u.label} ({u.shortLabel})</option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel htmlFor="prod-strategy" label="Estrategia de costo base" />
              <select
                id="prod-strategy"
                value={costStrategy}
                onChange={(e) => setCostStrategy(e.target.value as CostBaseStrategy)}
                className={inputClass}
              >
                <option value="latest">Último costo registrado</option>
                <option value="cheapest">Costo más barato</option>
                <option value="manual">Costo manual</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <FieldLabel htmlFor="prod-cost" label="Costo base (USD)" required />
              <input
                id="prod-cost"
                type="number"
                step="0.0001"
                min="0"
                value={manualCostUsd}
                onChange={(e) => setManualCostUsd(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="prod-profit" label="Ganancia objetivo (%)" required />
              <input
                id="prod-profit"
                type="number"
                step="0.01"
                min="0"
                value={targetProfitPct}
                onChange={(e) => setTargetProfitPct(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="prod-minstock" label={`Stock mínimo (${unit})`} />
              <input
                id="prod-minstock"
                type="number"
                step="0.01"
                min="0"
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
          </div>

          {!editing && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FieldLabel htmlFor="prod-initstock" label={`Stock inicial (${unit})`} />
                <input
                  id="prod-initstock"
                  type="number"
                  step="0.01"
                  min="0"
                  value={initialStock}
                  onChange={(e) => setInitialStock(e.target.value)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <div>
                <FieldLabel htmlFor="prod-img" label="Imagen (se comprime como Blob)" />
                <input
                  id="prod-img"
                  type="file"
                  accept="image/*"
                  onChange={(e) => setImageFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-xs text-slate-600 dark:text-slate-400 file:mr-3 file:rounded-lg file:border file:border-slate-300 dark:file:border-slate-700 file:bg-white dark:file:bg-slate-800 file:px-3 file:py-1.5 file:text-xs file:font-medium"
                />
              </div>
            </div>
          )}

          {editing && (
            <div>
              <FieldLabel htmlFor="prod-img-edit" label="Reemplazar imagen (Blob comprimido)" />
              <input
                id="prod-img-edit"
                type="file"
                accept="image/*"
                onChange={(e) => setImageFile(e.target.files?.[0] ?? null)}
                className="block w-full text-xs text-slate-600 dark:text-slate-400 file:mr-3 file:rounded-lg file:border file:border-slate-300 dark:file:border-slate-700 file:bg-white dark:file:bg-slate-800 file:px-3 file:py-1.5 file:text-xs file:font-medium"
              />
            </div>
          )}

          <div className="flex flex-wrap gap-6 pt-1">
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={isBasicProduct}
                onChange={(e) => setIsBasicProduct(e.target.checked)}
              />
              <span>Marcar como producto básico</span>
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={isManualPrice}
                onChange={(e) => setIsManualPrice(e.target.checked)}
              />
              <span>Fijar precio manual (proteger ante cambios de tasa)</span>
            </label>
          </div>

          {isManualPrice && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <FieldLabel htmlFor="man-curr" label="Moneda precio manual" />
                <select
                  id="man-curr"
                  value={manualPriceCurrency}
                  onChange={(e) => setManualPriceCurrency(e.target.value as CurrencyCode)}
                  className={inputClass}
                >
                  <option value="CUP">CUP</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                  <option value="USDT">USDT</option>
                </select>
              </div>
              <div>
                <FieldLabel htmlFor="man-amt" label="Precio manual" />
                <input
                  id="man-amt"
                  type="number"
                  step="0.01"
                  value={manualPriceAmount}
                  onChange={(e) => setManualPriceAmount(e.target.value)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
            </div>
          )}

          {previewPricing && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-xs space-y-1.5">
              <div className="font-medium text-slate-700 dark:text-slate-300">
                Precios resultantes (Markup real: {previewPricing.metricsByCurrency.USD.markupPct.toFixed(1)}% · Margen real: {previewPricing.metricsByCurrency.USD.marginPct.toFixed(1)}%)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums">
                <div>CUP: {formatMoney(previewPricing.roundedPrices.CUP.toString(), 'CUP', { locale })}</div>
                <div>USD: {formatMoney(previewPricing.roundedPrices.USD.toString(), 'USD', { locale })}</div>
                <div>EUR: {formatMoney(previewPricing.roundedPrices.EUR.toString(), 'EUR', { locale })}</div>
                <div>USDT: {formatMoney(previewPricing.roundedPrices.USDT.toString(), 'USDT', { locale })}</div>
              </div>
              {previewPricing.belowMinProfit && (
                <div className="text-amber-700 dark:text-amber-400 font-medium">
                  Advertencia: la ganancia resultante está por debajo del mínimo configurado ({settings?.minProductProfitPct}%).
                </div>
              )}
            </div>
          )}

          <div>
            <FieldLabel htmlFor="prod-notes" label="Notas" />
            <input id="prod-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFormOpen(false)} className={secondaryBtnClass}>
              Cancelar
            </button>
            <button type="submit" disabled={saving} className={primaryBtnClass}>
              {saving ? 'Guardando...' : 'Guardar producto'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Category Modal */}
      <ModalDialog open={catOpen} onClose={() => setCatOpen(false)} title="Nueva categoría" maxWidth="sm">
        <form onSubmit={handleSaveCategory} className="space-y-4">
          <div>
            <FieldLabel htmlFor="cat-name" label="Nombre de categoría" required />
            <input id="cat-name" value={catName} onChange={(e) => setCatName(e.target.value)} className={inputClass} required />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCatOpen(false)} className={secondaryBtnClass}>Cancelar</button>
            <button type="submit" className={primaryBtnClass}>Guardar</button>
          </div>
        </form>
      </ModalDialog>

      {/* History & Purchase Price Observation Modal */}
      <ModalDialog
        open={!!historyProduct}
        onClose={() => setHistoryProduct(null)}
        title={`Historial de costos: ${historyProduct?.name ?? ''}`}
        subtitle="Observaciones de precios en comercios y compras confirmadas (costo histórico vs reposición)."
      >
        {historyProduct && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-4 text-sm border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <div className="text-xs text-slate-500">Último costo histórico</div>
                <div className="font-semibold"><MoneyText value={historyProduct.historicalCostUsd} currency="USD" decimals={4} /></div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Costo actual de reposición ({historyProduct.costStrategy})</div>
                <div className="font-semibold"><MoneyText value={historyProduct.replacementCostUsd} currency="USD" decimals={4} /></div>
              </div>
            </div>

            <form onSubmit={handleAddObservation} className="space-y-3 border-b border-slate-200 dark:border-slate-800 pb-4">
              <h3 className="text-sm font-semibold">Registrar observación de precio (sin comprar)</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <FieldLabel label="Comercio" />
                  <select value={obsStoreId} onChange={(e) => setObsStoreId(e.target.value)} className={inputClass}>
                    <option value="">Sin comercio</option>
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <FieldLabel label="Presentación" />
                  <select value={obsPres} onChange={(e) => setObsPres(e.target.value as 'unit' | 'package')} className={inputClass}>
                    <option value="unit">Por unidad</option>
                    <option value="package">Por paquete / caja</option>
                  </select>
                </div>
                <div>
                  <FieldLabel label="Moneda" />
                  <select value={obsCurr} onChange={(e) => setObsCurr(e.target.value as CurrencyCode)} className={inputClass}>
                    <option value="CUP">CUP</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="USDT">USDT</option>
                  </select>
                </div>
                <div>
                  <FieldLabel label="Cantidad" />
                  <input type="number" step="0.01" value={obsQty} onChange={(e) => setObsQty(e.target.value)} className={inputClass} required />
                </div>
                {obsPres === 'package' && (
                  <div>
                    <FieldLabel label="Unidades/paquete" />
                    <input type="number" step="0.01" value={obsPerPkg} onChange={(e) => setObsPerPkg(e.target.value)} className={inputClass} required />
                  </div>
                )}
                <div>
                  <FieldLabel label="Contenido neto c/u" />
                  <input type="number" step="0.01" value={obsNet} onChange={(e) => setObsNet(e.target.value)} className={inputClass} required />
                </div>
                <div>
                  <FieldLabel label="Unidad contenido" />
                  <select value={obsUnit} onChange={(e) => setObsUnit(e.target.value as UnitCode)} className={inputClass}>
                    {ALL_UNITS.map((u) => (
                      <option key={u.code} value={u.code}>{u.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <FieldLabel label="Precio total observado" required />
                  <input type="number" step="0.01" value={obsPrice} onChange={(e) => setObsPrice(e.target.value)} className={inputClass} required />
                </div>
              </div>
              <button type="submit" className={primaryBtnClass}>Registrar observación</button>
            </form>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Registros históricos ({historyLogs.length})</h3>
              {historyLogs.length === 0 ? (
                <p className="text-xs text-slate-500">No hay observaciones ni compras previas para este producto.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                        <th className="py-1.5 pr-3">Fecha</th>
                        <th className="py-1.5 pr-3">Presentación</th>
                        <th className="py-1.5 pr-3 text-right">Total</th>
                        <th className="py-1.5 pr-3 text-right">Costo/u (USD)</th>
                        <th className="py-1.5 text-right">Costo/u (CUP)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {historyLogs.map((l) => (
                        <tr key={l.id}>
                          <td className="py-2 pr-3 font-mono">{new Date(l.observedAt).toLocaleDateString(locale)}</td>
                          <td className="py-2 pr-3">{l.presentation === 'package' ? `${l.quantity}×${l.unitsPerPackage}` : l.quantity} ({l.netContentPerItem} {l.itemUnit})</td>
                          <td className="py-2 pr-3 text-right"><MoneyText value={l.totalPrice} currency={l.currency} /></td>
                          <td className="py-2 pr-3 text-right"><MoneyText value={l.unitCostUsd} currency="USD" decimals={4} /></td>
                          <td className="py-2 text-right"><MoneyText value={l.unitCostCup} currency="CUP" /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
};
