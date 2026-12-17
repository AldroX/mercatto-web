import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, ClipboardCheck, MapPin, Plus, Share2, Trash2 } from 'lucide-react';
import Decimal from 'decimal.js';
import { CurrencyCode, d, formatMoney } from '../../core/business-engine';
import {
  ComboEntity,
  CustomerEntity,
  DeliveryZoneEntity,
  OrderEntity,
  OrderItemEntity,
  OrderStatus,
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

const STATUS_LABELS: Record<OrderStatus, string> = {
  quote: 'Cotización',
  confirmed: 'Confirmado',
  preparing: 'En preparación',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
};

interface DraftOrderLine {
  itemType: 'product' | 'combo';
  refId: string;
  quantity: string;
}

export const OrdersPage: React.FC = () => {
  const { useCases, settings, notifyDataChanged, dataRevision } = useServices();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<OrderEntity[]>([]);
  const [orderItems, setOrderItems] = useState<OrderItemEntity[]>([]);
  const [customers, setCustomers] = useState<CustomerEntity[]>([]);
  const [products, setProducts] = useState<ProductEntity[]>([]);
  const [combos, setCombos] = useState<ComboEntity[]>([]);
  const [zones, setZones] = useState<DeliveryZoneEntity[]>([]);

  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');

  // New Order Modal
  const [orderModal, setOrderModal] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('CUP');
  const [deliveryZoneId, setDeliveryZoneId] = useState('');
  const [discountCup, setDiscountCup] = useState('0');
  const [orderStatus, setOrderStatus] = useState<'quote' | 'confirmed'>('confirmed');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftOrderLine[]>([]);

  // Payment Modal
  const [payOrder, setPayOrder] = useState<OrderEntity | null>(null);
  const [payCurr, setPayCurr] = useState<CurrencyCode>('CUP');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Efectivo');

  // Zones Modal & Prep List Modal
  const [zonesModal, setZonesModal] = useState(false);
  const [zoneName, setZoneName] = useState('');
  const [zoneCost, setZoneCost] = useState('200');
  const [zoneTime, setZoneTime] = useState('24h');
  const [prepOpen, setPrepOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    const [ordData, custs, prods, cbData, z] = await Promise.all([
      useCases.listOrders(),
      useCases.listCustomers(),
      useCases.listProducts(),
      useCases.listCombos(),
      useCases.listDeliveryZones(),
    ]);
    setOrders(ordData.orders);
    setOrderItems(ordData.items);
    setCustomers(custs);
    setProducts(prods);
    setCombos(cbData.combos);
    setZones(z);
    if (!customerId && custs.length > 0) setCustomerId(custs[0].id);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, [dataRevision]);

  const custMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const zoneMap = useMemo(() => new Map(zones.map((z) => [z.id, z])), [zones]);

  const openNewOrder = () => {
    const defaultItem: DraftOrderLine | null = products[0]
      ? { itemType: 'product', refId: products[0].id, quantity: '1' }
      : combos[0]
        ? { itemType: 'combo', refId: combos[0].id, quantity: '1' }
        : null;
    setLines(defaultItem ? [defaultItem] : []);
    setOrderModal(true);
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await useCases.createOrder({
        customerId,
        currency,
        deliveryZoneId: deliveryZoneId || undefined,
        discountCup,
        status: orderStatus,
        notes,
        items: lines.map((l) => ({
          itemType: l.itemType,
          productId: l.itemType === 'product' ? l.refId : undefined,
          comboId: l.itemType === 'combo' ? l.refId : undefined,
          quantity: l.quantity,
        })),
      });
      setOrderModal(false);
      notifyDataChanged();
      await load();
      showToast(
        orderStatus === 'confirmed'
          ? 'Pedido confirmado: precios congelados e inventario descontado.'
          : 'Cotización guardada.',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error creando pedido', 'error');
    }
  };

  const handlePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payOrder) return;
    try {
      await useCases.registerOrderPayment({
        orderId: payOrder.id,
        currency: payCurr,
        amount: payAmount,
        method: payMethod,
      });
      setPayOrder(null);
      setPayAmount('');
      notifyDataChanged();
      await load();
      showToast('Pago registrado e ingresado en caja.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error registrando pago', 'error');
    }
  };

  const handleAddZone = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await useCases.saveDeliveryZone({ name: zoneName, costCup: zoneCost, estimatedTime: zoneTime });
      setZoneName('');
      notifyDataChanged();
      await load();
      showToast('Zona de entrega agregada.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error guardando zona', 'error');
    }
  };

  const shareOrderWhatsApp = async (o: OrderEntity) => {
    const locale = settings?.locale ?? 'es-ES';
    const items = orderItems.filter((i) => i.orderId === o.id);
    const cust = custMap.get(o.customerId);
    const text = [
      `*Pedido ${o.orderNumber}* (${STATUS_LABELS[o.status]})`,
      `Cliente: ${cust?.name ?? 'Cliente'}`,
      ...items.map((i) => `• ${i.quantity} ${i.unitSnapshot} × ${i.nameSnapshot}: ${formatMoney(i.subtotalCupSnapshot, 'CUP', { locale })}`),
      o.deliveryCostCup !== '0' ? `Entrega: ${formatMoney(o.deliveryCostCup, 'CUP', { locale })}` : '',
      o.discountCup !== '0' ? `Descuento: -${formatMoney(o.discountCup, 'CUP', { locale })}` : '',
      `*Total: ${formatMoney(o.totalCup, 'CUP', { locale })}*`,
      `Pagado: ${formatMoney(o.paidCup, 'CUP', { locale })}`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(text);
      showToast('Detalle del pedido copiado para compartir.', 'success');
    } catch {
      showToast('No se pudo copiar al portapapeles.', 'warning');
    }
  };

  // Aggregated prep list for confirmed / preparing orders
  const prepAggregation = useMemo(() => {
    const activeOrders = orders.filter((o) => o.status === 'confirmed' || o.status === 'preparing');
    const activeIds = new Set(activeOrders.map((o) => o.id));
    const counts = new Map<string, { name: string; unit: string; qty: Decimal }>();

    for (const item of orderItems) {
      if (!activeIds.has(item.orderId)) continue;
      const key = `${item.itemType}-${item.nameSnapshot}`;
      const curr = counts.get(key) ?? { name: item.nameSnapshot, unit: item.unitSnapshot, qty: new Decimal(0) };
      curr.qty = curr.qty.plus(d(item.quantity));
      counts.set(key, curr);
    }
    return { activeOrders, items: Array.from(counts.values()) };
  }, [orders, orderItems]);

  const filtered = useMemo(
    () => (statusFilter === 'all' ? orders : orders.filter((o) => o.status === statusFilter)),
    [orders, statusFilter]
  );

  if (loading) return <LoadingState label="Cargando pedidos y entregas..." />;
  const locale = settings?.locale ?? 'es-ES';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pedidos y entregas"
        description="Cotizaciones, confirmación con precios congelados, pagos parciales, zonas de entrega y lista de preparación."
        actions={
          <>
            <button type="button" onClick={() => setZonesModal(true)} className={secondaryBtnClass}>
              <MapPin className="w-4 h-4" />
              Zonas ({zones.length})
            </button>
            <button type="button" onClick={() => setPrepOpen(true)} className={secondaryBtnClass}>
              <ClipboardCheck className="w-4 h-4" />
              Preparación ({prepAggregation.activeOrders.length})
            </button>
            <button
              type="button"
              onClick={openNewOrder}
              disabled={customers.length === 0 || (products.length === 0 && combos.length === 0)}
              className={primaryBtnClass}
            >
              <Plus className="w-4 h-4" />
              Nuevo pedido
            </button>
          </>
        }
      />

      <div className="inline-flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
        {(['all', 'quote', 'confirmed', 'preparing', 'delivered', 'cancelled'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              statusFilter === st ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {st === 'all' ? 'Todos' : STATUS_LABELS[st]}
          </button>
        ))}
      </div>

      {customers.length === 0 ? (
        <EmptyState
          title="Registra al menos un cliente"
          description="Crea un cliente en la sección Clientes antes de emitir pedidos o cotizaciones."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Sin pedidos registrados"
          description="Crea una cotización o pedido confirmado para congelar precios y descontar inventario."
          actionLabel="Crear primer pedido"
          onAction={openNewOrder}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((o) => {
            const items = orderItems.filter((i) => i.orderId === o.id);
            const balanceCup = Decimal.max(0, d(o.totalCup).minus(d(o.paidCup)));
            const cust = custMap.get(o.customerId);
            const zone = o.deliveryZoneId ? zoneMap.get(o.deliveryZoneId) : undefined;

            return (
              <div key={o.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-sm">
                      {o.orderNumber} · {cust?.name ?? 'Cliente'} ·{' '}
                      <span className="text-[#0F4C5C] dark:text-[#58C4E0]">{STATUS_LABELS[o.status]}</span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {new Date(o.orderedAt).toLocaleString(locale)}
                      {zone ? ` · Zona: ${zone.name}` : ''} · Tasa aplicada: {o.appliedRateToCup} CUP
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="text-right mr-2">
                      <div className="font-semibold"><MoneyText value={o.totalCup} currency="CUP" /></div>
                      <div className="text-xs text-slate-500">
                        Pendiente: <MoneyText value={balanceCup.toString()} currency="CUP" />
                      </div>
                    </div>

                    <select
                      value={o.status}
                      onChange={async (e) => {
                        try {
                          await useCases.updateOrderStatus(o.id, e.target.value as OrderStatus);
                          notifyDataChanged();
                          await load();
                          showToast('Estado del pedido actualizado.', 'success');
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : 'Error', 'error');
                        }
                      }}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                      aria-label={`Estado de ${o.orderNumber}`}
                    >
                      <option value="quote">Cotización</option>
                      <option value="confirmed">Confirmado</option>
                      <option value="preparing">En preparación</option>
                      <option value="delivered">Entregado</option>
                      <option value="cancelled">Cancelado</option>
                    </select>

                    {o.status !== 'cancelled' && balanceCup.gt(0) && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayOrder(o);
                          setPayAmount(balanceCup.toFixed(2));
                          setPayCurr('CUP');
                        }}
                        className={secondaryBtnClass}
                      >
                        <Banknote className="w-3.5 h-3.5" />
                        Cobrar
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => shareOrderWhatsApp(o)}
                      className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
                      aria-label="Copiar detalle para compartir"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="border-t border-slate-100 dark:border-slate-800 pt-2 text-xs space-y-1">
                  {items.map((it) => (
                    <div key={it.id} className="flex justify-between text-slate-600 dark:text-slate-300">
                      <span>{it.quantity} {it.unitSnapshot} × {it.nameSnapshot}</span>
                      <MoneyText value={it.subtotalCupSnapshot} currency="CUP" />
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Order Modal */}
      <ModalDialog open={orderModal} onClose={() => setOrderModal(false)} title="Nuevo pedido o cotización" maxWidth="lg">
        <form onSubmit={handleCreateOrder} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <FieldLabel label="Cliente" required />
              <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className={inputClass} required>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel label="Moneda referencia" />
              <select value={currency} onChange={(e) => setCurrency(e.target.value as CurrencyCode)} className={inputClass}>
                <option value="CUP">CUP</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="USDT">USDT</option>
              </select>
            </div>
            <div>
              <FieldLabel label="Estado inicial" />
              <select value={orderStatus} onChange={(e) => setOrderStatus(e.target.value as 'quote' | 'confirmed')} className={inputClass}>
                <option value="confirmed">Confirmado (congela precios y descuenta stock)</option>
                <option value="quote">Cotización (no descuenta stock)</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Artículos del pedido</span>
              <button
                type="button"
                onClick={() => {
                  const defaultRef = products[0]
                    ? { itemType: 'product' as const, refId: products[0].id, quantity: '1' }
                    : { itemType: 'combo' as const, refId: combos[0].id, quantity: '1' };
                  setLines((prev) => [...prev, defaultRef]);
                }}
                className={secondaryBtnClass}
              >
                <Plus className="w-3.5 h-3.5" /> Agregar artículo
              </button>
            </div>
            {lines.map((l, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-end">
                <div className="col-span-3">
                  <select
                    value={l.itemType}
                    onChange={(e) => {
                      const nextType = e.target.value as 'product' | 'combo';
                      const nextId = nextType === 'product' ? products[0]?.id ?? '' : combos[0]?.id ?? '';
                      setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, itemType: nextType, refId: nextId } : r)));
                    }}
                    className={inputClass}
                  >
                    <option value="product" disabled={products.length === 0}>Producto</option>
                    <option value="combo" disabled={combos.length === 0}>Combo</option>
                  </select>
                </div>
                <div className="col-span-6">
                  <select
                    value={l.refId}
                    onChange={(e) =>
                      setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, refId: e.target.value } : r)))
                    }
                    className={inputClass}
                  >
                    {(l.itemType === 'product' ? products : combos).map((it) => (
                      <option key={it.id} value={it.id}>{it.name} ({it.priceCup} CUP)</option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={l.quantity}
                    onChange={(e) =>
                      setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))
                    }
                    className={`${inputClass} font-mono tabular-nums`}
                    required
                  />
                </div>
                <div className="col-span-1 flex justify-end">
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-2 text-red-600 rounded"
                      aria-label="Quitar línea"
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
              <FieldLabel label="Zona de entrega" />
              <select value={deliveryZoneId} onChange={(e) => setDeliveryZoneId(e.target.value)} className={inputClass}>
                <option value="">Recogida local (0 CUP)</option>
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>{z.name} (+{z.costCup} CUP)</option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel label="Descuento (CUP)" />
              <input type="number" step="0.01" min="0" value={discountCup} onChange={(e) => setDiscountCup(e.target.value)} className={`${inputClass} font-mono tabular-nums`} />
            </div>
          </div>

          <div>
            <FieldLabel label="Notas" />
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOrderModal(false)} className={secondaryBtnClass}>Cancelar</button>
            <button type="submit" className={primaryBtnClass}>Guardar pedido</button>
          </div>
        </form>
      </ModalDialog>

      {/* Register Payment Modal */}
      <ModalDialog open={!!payOrder} onClose={() => setPayOrder(null)} title={`Registrar cobro: ${payOrder?.orderNumber ?? ''}`} maxWidth="sm">
        <form onSubmit={handlePayment} className="space-y-3">
          <div>
            <FieldLabel label="Moneda de pago" />
            <select value={payCurr} onChange={(e) => setPayCurr(e.target.value as CurrencyCode)} className={inputClass}>
              <option value="CUP">CUP</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
              <option value="USDT">USDT</option>
            </select>
          </div>
          <div>
            <FieldLabel label={`Monto recibido (${payCurr})`} required />
            <input type="number" step="0.01" min="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className={`${inputClass} font-mono tabular-nums`} required />
          </div>
          <div>
            <FieldLabel label="Método" />
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className={inputClass}>
              <option value="Efectivo">Efectivo</option>
              <option value="Transferencia">Transferencia</option>
              <option value="Cripto / USDT">Cripto / USDT</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPayOrder(null)} className={secondaryBtnClass}>Cancelar</button>
            <button type="submit" className={primaryBtnClass}>Registrar pago</button>
          </div>
        </form>
      </ModalDialog>

      {/* Delivery Zones Modal */}
      <ModalDialog open={zonesModal} onClose={() => setZonesModal(false)} title="Zonas y tarifas de entrega" maxWidth="md">
        <div className="space-y-4">
          <form onSubmit={handleAddZone} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
            <div className="sm:col-span-2">
              <FieldLabel label="Nombre de zona" required />
              <input value={zoneName} onChange={(e) => setZoneName(e.target.value)} className={inputClass} required />
            </div>
            <div>
              <FieldLabel label="Costo (CUP)" required />
              <input type="number" step="1" value={zoneCost} onChange={(e) => setZoneCost(e.target.value)} className={inputClass} required />
            </div>
            <button type="submit" className={primaryBtnClass}>Agregar</button>
          </form>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            {zones.map((z) => (
              <div key={z.id} className="py-2 flex justify-between">
                <span>{z.name} <span className="text-xs text-slate-500">({z.estimatedTime || 'Estándar'})</span></span>
                <MoneyText value={z.costCup} currency="CUP" />
              </div>
            ))}
          </div>
        </div>
      </ModalDialog>

      {/* Prep List Modal */}
      <ModalDialog open={prepOpen} onClose={() => setPrepOpen(false)} title="Lista consolidada de preparación" maxWidth="md">
        {prepAggregation.items.length === 0 ? (
          <p className="text-sm text-slate-500">No hay pedidos confirmados o en preparación pendientes de despacho.</p>
        ) : (
          <div className="space-y-2 text-sm">
            {prepAggregation.items.map((item, idx) => (
              <div key={idx} className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="font-medium">{item.name}</span>
                <span className="font-mono tabular-nums">{item.qty.toString()} {item.unit}</span>
              </div>
            ))}
          </div>
        )}
      </ModalDialog>
    </div>
  );
};
