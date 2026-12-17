import React, { useEffect, useMemo, useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { ALL_UNITS, CurrencyCode, UnitCode } from '../../core/business-engine';
import {
  ProductEntity,
  PurchaseEntity,
  PurchaseItemEntity,
  StoreEntity,
  SupplierEntity,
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

interface DraftLine {
  productId: string;
  presentation: 'unit' | 'package';
  quantity: string;
  unitsPerPackage: string;
  itemUnit: UnitCode;
  netContentPerItem: string;
  totalPrice: string;
}

export const PurchasesPage: React.FC = () => {
  const { useCases, settings, notifyDataChanged, dataRevision } = useServices();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [purchases, setPurchases] = useState<PurchaseEntity[]>([]);
  const [purchaseItems, setPurchaseItems] = useState<PurchaseItemEntity[]>([]);
  const [products, setProducts] = useState<ProductEntity[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierEntity[]>([]);
  const [stores, setStores] = useState<StoreEntity[]>([]);

  const [open, setOpen] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [storeId, setStoreId] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [extraExpenses, setExtraExpenses] = useState('0');
  const [deductFromCash, setDeductFromCash] = useState(true);
  const [purchasedAt, setPurchasedAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [confirmImmediately, setConfirmImmediately] = useState(true);
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);

  const load = async () => {
    setLoading(true);
    const [pData, prods, sups, st] = await Promise.all([
      useCases.listPurchases(),
      useCases.listProducts(),
      useCases.listSuppliers(),
      useCases.listStores(),
    ]);
    setPurchases(pData.purchases);
    setPurchaseItems(pData.items);
    setProducts(prods);
    setSuppliers(sups);
    setStores(st);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, [dataRevision]);

  const prodMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const supMap = useMemo(() => new Map(suppliers.map((s) => [s.id, s.name])), [suppliers]);

  const openModal = () => {
    const firstProd = products[0];
    setLines(
      firstProd
        ? [
            {
              productId: firstProd.id,
              presentation: 'unit',
              quantity: '1',
              unitsPerPackage: '1',
              itemUnit: firstProd.unit,
              netContentPerItem: '1',
              totalPrice: '10',
            },
          ]
        : []
    );
    setOpen(true);
  };

  const addLine = () => {
    const firstProd = products[0];
    if (!firstProd) return;
    setLines((prev) => [
      ...prev,
      {
        productId: firstProd.id,
        presentation: 'unit',
        quantity: '1',
        unitsPerPackage: '1',
        itemUnit: firstProd.unit,
        netContentPerItem: '1',
        totalPrice: '0',
      },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await useCases.createAndConfirmPurchase({
        supplierId: supplierId || undefined,
        storeId: storeId || undefined,
        currency,
        extraExpenses,
        deductFromCash,
        purchasedAt: new Date(purchasedAt).toISOString(),
        confirmImmediately,
        notes,
        items: lines,
      });
      setOpen(false);
      notifyDataChanged();
      await load();
      showToast(
        confirmImmediately
          ? 'Compra confirmada: inventario y costos actualizados.'
          : 'Borrador de compra guardado.',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error registrando compra', 'error');
    }
  };

  const handleConfirmDraft = async (id: string) => {
    try {
      await useCases.confirmPurchase(id);
      notifyDataChanged();
      await load();
      showToast('Compra confirmada e inventario actualizado.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al confirmar compra', 'error');
    }
  };

  if (loading) return <LoadingState label="Cargando compras..." />;
  const locale = settings?.locale ?? 'es-ES';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Compras reales"
        description="Registra compras por unidad o paquete con gastos adicionales y actualiza inventario y costos al confirmar."
        actions={
          <button
            type="button"
            onClick={openModal}
            disabled={products.length === 0}
            className={primaryBtnClass}
          >
            <Plus className="w-4 h-4" />
            Registrar compra
          </button>
        }
      />

      {products.length === 0 ? (
        <EmptyState
          title="Necesitas productos en el catálogo"
          description="Crea al menos un producto en la sección Productos antes de registrar compras."
        />
      ) : purchases.length === 0 ? (
        <EmptyState
          title="Sin compras registradas"
          description="Al confirmar una compra se registra automáticamente la entrada en inventario y el historial de costo."
          actionLabel="Registrar primera compra"
          onAction={openModal}
        />
      ) : (
        <div className="space-y-3">
          {purchases.map((p) => {
            const items = purchaseItems.filter((i) => i.purchaseId === p.id);
            return (
              <div
                key={p.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm">
                      Compra #{p.id.slice(0, 8)} ·{' '}
                      <span className={p.status === 'confirmed' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                        {p.status === 'confirmed' ? 'Confirmada' : p.status === 'draft' ? 'Borrador' : 'Cancelada'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {new Date(p.purchasedAt).toLocaleString(locale)} ·{' '}
                      {p.supplierId ? supMap.get(p.supplierId) ?? 'Proveedor' : 'Proveedor directo'} · Tasa aplicada: {p.appliedRateToCup} CUP
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="font-semibold"><MoneyText value={p.total} currency={p.currency} /></div>
                      <div className="text-xs text-slate-500"><MoneyText value={p.totalCup} currency="CUP" /></div>
                    </div>
                    {p.status === 'draft' && (
                      <button type="button" onClick={() => handleConfirmDraft(p.id)} className={primaryBtnClass}>
                        <Check className="w-4 h-4" />
                        Confirmar
                      </button>
                    )}
                  </div>
                </div>

                <div className="border-t border-slate-100 dark:border-slate-800 pt-2 text-xs space-y-1">
                  {items.map((it) => (
                    <div key={it.id} className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                      <span>
                        {prodMap.get(it.productId)?.name ?? 'Producto'} ({it.quantityInProductUnit} {prodMap.get(it.productId)?.unit ?? ''})
                      </span>
                      <span className="font-mono tabular-nums">
                        <MoneyText value={it.totalPrice} currency={p.currency} /> (c/u <MoneyText value={it.computedUnitCostUsd} currency="USD" decimals={4} />)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ModalDialog open={open} onClose={() => setOpen(false)} title="Registrar compra" maxWidth="xl">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <FieldLabel label="Proveedor" />
              <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={inputClass}>
                <option value="">Directo / sin asignar</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel label="Comercio" />
              <select value={storeId} onChange={(e) => setStoreId(e.target.value)} className={inputClass}>
                <option value="">Ninguno</option>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel label="Moneda" />
              <select value={currency} onChange={(e) => setCurrency(e.target.value as CurrencyCode)} className={inputClass}>
                <option value="USD">USD</option>
                <option value="CUP">CUP</option>
                <option value="EUR">EUR</option>
                <option value="USDT">USDT</option>
              </select>
            </div>
            <div>
              <FieldLabel label={`Gastos adicionales (${currency})`} />
              <input
                type="number"
                step="0.01"
                min="0"
                value={extraExpenses}
                onChange={(e) => setExtraExpenses(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Líneas de compra</span>
              <button type="button" onClick={addLine} className={secondaryBtnClass}>
                <Plus className="w-3.5 h-3.5" /> Agregar línea
              </button>
            </div>
            {lines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-2 sm:grid-cols-7 gap-2 items-end border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                <div className="col-span-2">
                  <FieldLabel label="Producto" />
                  <select
                    value={line.productId}
                    onChange={(e) => {
                      const prod = prodMap.get(e.target.value);
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, productId: e.target.value, itemUnit: prod?.unit ?? 'unit' } : l
                        )
                      );
                    }}
                    className={inputClass}
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>{p.name} ({p.unit})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <FieldLabel label="Tipo" />
                  <select
                    value={line.presentation}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, presentation: e.target.value as 'unit' | 'package' } : l))
                      )
                    }
                    className={inputClass}
                  >
                    <option value="unit">Unidad</option>
                    <option value="package">Paquete</option>
                  </select>
                </div>
                <div>
                  <FieldLabel label="Cant." />
                  <input
                    type="number"
                    step="0.01"
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, quantity: e.target.value } : l)))
                    }
                    className={inputClass}
                    required
                  />
                </div>
                <div>
                  <FieldLabel label={line.presentation === 'package' ? 'U/paquete' : 'Cont. c/u'} />
                  <input
                    type="number"
                    step="0.01"
                    value={line.presentation === 'package' ? line.unitsPerPackage : line.netContentPerItem}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? line.presentation === 'package'
                              ? { ...l, unitsPerPackage: e.target.value }
                              : { ...l, netContentPerItem: e.target.value }
                            : l
                        )
                      )
                    }
                    className={inputClass}
                    required
                  />
                </div>
                <div>
                  <FieldLabel label={`Total (${currency})`} />
                  <input
                    type="number"
                    step="0.01"
                    value={line.totalPrice}
                    onChange={(e) =>
                      setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, totalPrice: e.target.value } : l)))
                    }
                    className={inputClass}
                    required
                  />
                </div>
                <div className="flex items-center gap-1">
                  <select
                    value={line.itemUnit}
                    onChange={(e) =>
                      setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, itemUnit: e.target.value as UnitCode } : l)))
                    }
                    className={inputClass}
                    aria-label="Unidad"
                  >
                    {ALL_UNITS.map((u) => (
                      <option key={u.code} value={u.code}>{u.shortLabel}</option>
                    ))}
                  </select>
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-2 text-red-600 hover:bg-red-50 rounded-lg"
                      aria-label="Eliminar línea"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <FieldLabel label="Fecha de compra" />
              <input type="datetime-local" value={purchasedAt} onChange={(e) => setPurchasedAt(e.target.value)} className={inputClass} />
            </div>
            <div>
              <FieldLabel label="Notas" />
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} />
            </div>
          </div>

          <div className="flex flex-wrap gap-5 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={confirmImmediately} onChange={(e) => setConfirmImmediately(e.target.checked)} />
              <span>Confirmar inmediatamente (ingresar al inventario)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={deductFromCash} onChange={(e) => setDeductFromCash(e.target.checked)} />
              <span>Descontar de la caja en {currency} al confirmar</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className={secondaryBtnClass}>Cancelar</button>
            <button type="submit" className={primaryBtnClass}>Guardar compra</button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};
