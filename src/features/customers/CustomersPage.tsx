import React, { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import Decimal from 'decimal.js';
import { d } from '../../core/business-engine';
import { CustomerEntity, OrderEntity } from '../../core/database/entities';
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

export const CustomersPage: React.FC = () => {
  const { useCases, notifyDataChanged, dataRevision } = useServices();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [customers, setCustomers] = useState<CustomerEntity[]>([]);
  const [orders, setOrders] = useState<OrderEntity[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');

  const load = async () => {
    setLoading(true);
    const [custs, ordData] = await Promise.all([useCases.listCustomers(), useCases.listOrders()]);
    setCustomers(custs);
    setOrders(ordData.orders);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, [dataRevision]);

  const customerStats = useMemo(() => {
    const map = new Map<string, { orders: number; totalCup: Decimal; pendingCup: Decimal }>();
    for (const o of orders) {
      if (o.status === 'cancelled' || o.status === 'quote') continue;
      const prev = map.get(o.customerId) ?? { orders: 0, totalCup: new Decimal(0), pendingCup: new Decimal(0) };
      prev.orders += 1;
      prev.totalCup = prev.totalCup.plus(d(o.totalCup));
      const balance = Decimal.max(0, d(o.totalCup).minus(d(o.paidCup)));
      prev.pendingCup = prev.pendingCup.plus(balance);
      map.set(o.customerId, prev);
    }
    return map;
  }, [orders]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await useCases.saveCustomer({ name, phone, address, notes });
      setName('');
      setPhone('');
      setAddress('');
      setNotes('');
      setOpen(false);
      notifyDataChanged();
      await load();
      showToast('Cliente guardado.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error guardando cliente', 'error');
    }
  };

  if (loading) return <LoadingState label="Cargando clientes..." />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clientes y saldos"
        description="Administra tu cartera de clientes, historial de pedidos y cuentas por cobrar."
        actions={
          <button type="button" onClick={() => setOpen(true)} className={primaryBtnClass}>
            <Plus className="w-4 h-4" />
            Nuevo cliente
          </button>
        }
      />

      {customers.length === 0 ? (
        <EmptyState
          title="Sin clientes registrados"
          description="Registra tus clientes para emitir pedidos, controlar entregas y gestionar pagos parciales."
          actionLabel="Registrar primer cliente"
          onAction={() => setOpen(true)}
        />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-3 px-4">Cliente</th>
                <th className="py-3 px-3">Teléfono / Dirección</th>
                <th className="py-3 px-3 text-right">Pedidos</th>
                <th className="py-3 px-3 text-right">Total comprado</th>
                <th className="py-3 px-4 text-right">Saldo pendiente</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {customers.map((c) => {
                const st = customerStats.get(c.id);
                return (
                  <tr key={c.id}>
                    <td className="py-3 px-4 font-medium">{c.name}</td>
                    <td className="py-3 px-3 text-xs text-slate-500">
                      {c.phone || 'Sin teléfono'} · {c.address || 'Sin dirección'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{st?.orders ?? 0}</td>
                    <td className="py-3 px-3 text-right">
                      <MoneyText value={st?.totalCup.toString() ?? '0'} currency="CUP" />
                    </td>
                    <td className={`py-3 px-4 text-right font-semibold ${st?.pendingCup.gt(0) ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                      <MoneyText value={st?.pendingCup.toString() ?? '0'} currency="CUP" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ModalDialog open={open} onClose={() => setOpen(false)} title="Nuevo cliente" maxWidth="sm">
        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <FieldLabel label="Nombre completo" required />
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} required />
          </div>
          <div>
            <FieldLabel label="Teléfono / WhatsApp" />
            <input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass} />
          </div>
          <div>
            <FieldLabel label="Dirección de entrega" />
            <input value={address} onChange={(e) => setAddress(e.target.value)} className={inputClass} />
          </div>
          <div>
            <FieldLabel label="Notas" />
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className={secondaryBtnClass}>Cancelar</button>
            <button type="submit" className={primaryBtnClass}>Guardar</button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};
