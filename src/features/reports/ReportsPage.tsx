import React, { useEffect, useMemo, useState } from 'react';
import { FileDown, FileSpreadsheet } from 'lucide-react';
import Decimal from 'decimal.js';
import { d, formatMoney } from '../../core/business-engine';
import { exportReportToExcel, exportReportToPdf } from '../../core/export/reportsExport';
import {
  CustomerEntity,
  ExpenseEntity,
  OrderEntity,
  OrderItemEntity,
} from '../../core/database/entities';
import { useServices } from '../../core/di/ServiceContext';
import { useToast } from '../../shared/components/ToastContext';
import {
  FieldLabel,
  inputClass,
  LoadingState,
  MoneyText,
  PageHeader,
  primaryBtnClass,
  secondaryBtnClass,
} from '../../shared/components/UiPrimitives';

export const ReportsPage: React.FC = () => {
  const { useCases, settings, dataRevision } = useServices();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<OrderEntity[]>([]);
  const [orderItems, setOrderItems] = useState<OrderItemEntity[]>([]);
  const [customers, setCustomers] = useState<CustomerEntity[]>([]);
  const [expenses, setExpenses] = useState<ExpenseEntity[]>([]);

  const [fromDate, setFromDate] = useState(() => {
    const dt = new Date();
    dt.setDate(1);
    return dt.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));

  useEffect(() => {
    let mounted = true;
    (async () => {
      setLoading(true);
      const [ordData, custs, fin] = await Promise.all([
        useCases.listOrders(),
        useCases.listCustomers(),
        useCases.listFinanceData(),
      ]);
      if (!mounted) return;
      setOrders(ordData.orders);
      setOrderItems(ordData.items);
      setCustomers(custs);
      setExpenses(fin.expenses);
      setLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, [useCases, dataRevision]);

  const custMap = useMemo(() => new Map(customers.map((c) => [c.id, c.name])), [customers]);

  const reportData = useMemo(() => {
    const startMs = Date.parse(`${fromDate}T00:00:00`);
    const endMs = Date.parse(`${toDate}T23:59:59`);

    const periodOrders = orders.filter((o) => {
      if (o.status === 'cancelled' || o.status === 'quote') return false;
      const t = Date.parse(o.orderedAt);
      return t >= startMs && t <= endMs;
    });

    const periodExpenses = expenses.filter((e) => {
      const t = Date.parse(e.spentAt);
      return t >= startMs && t <= endMs;
    });

    const salesCup = periodOrders.reduce((acc, o) => acc.plus(d(o.totalCup)), new Decimal(0));
    const grossProfitCup = periodOrders.reduce((acc, o) => acc.plus(d(o.profitCupSnapshot)), new Decimal(0));
    const expCup = periodExpenses.reduce((acc, e) => acc.plus(d(e.amountCup)), new Decimal(0));
    const netProfitCup = grossProfitCup.minus(expCup);

    const receivables = orders
      .filter((o) => o.status !== 'cancelled' && o.status !== 'quote' && d(o.totalCup).gt(d(o.paidCup)))
      .map((o) => ({
        order: o,
        pendingCup: d(o.totalCup).minus(d(o.paidCup)),
      }));

    const totalReceivablesCup = receivables.reduce((acc, r) => acc.plus(r.pendingCup), new Decimal(0));

    // Top combos
    const periodIds = new Set(periodOrders.map((o) => o.id));
    const comboCounts = new Map<string, { name: string; qty: Decimal; revenueCup: Decimal }>();
    for (const oi of orderItems) {
      if (!periodIds.has(oi.orderId) || oi.itemType !== 'combo') continue;
      const curr = comboCounts.get(oi.nameSnapshot) ?? { name: oi.nameSnapshot, qty: new Decimal(0), revenueCup: new Decimal(0) };
      curr.qty = curr.qty.plus(d(oi.quantity));
      curr.revenueCup = curr.revenueCup.plus(d(oi.subtotalCupSnapshot));
      comboCounts.set(oi.nameSnapshot, curr);
    }

    return {
      periodOrders,
      salesCup,
      grossProfitCup,
      expCup,
      netProfitCup,
      receivables,
      totalReceivablesCup,
      topCombos: Array.from(comboCounts.values()).sort((a, b) => b.qty.minus(a.qty).toNumber()),
    };
  }, [orders, orderItems, expenses, fromDate, toDate]);

  if (loading) return <LoadingState label="Preparando reportes..." />;
  const locale = settings?.locale ?? 'es-ES';

  const handleExportExcel = async () => {
    try {
      await exportReportToExcel(`comercia_reporte_${fromDate}_${toDate}`, [
        {
          title: 'Ventas del período',
          subtitle: `Del ${fromDate} al ${toDate}`,
          headers: ['Pedido', 'Fecha', 'Cliente', 'Estado', 'Total (CUP)', 'Pagado (CUP)', 'Ganancia bruta (CUP)'],
          rows: reportData.periodOrders.map((o) => [
            o.orderNumber,
            o.orderedAt.slice(0, 10),
            custMap.get(o.customerId) ?? 'Cliente',
            o.status,
            d(o.totalCup).toNumber(),
            d(o.paidCup).toNumber(),
            d(o.profitCupSnapshot).toNumber(),
          ]),
          summaryLines: [
            { label: 'Total Ventas CUP', value: formatMoney(reportData.salesCup.toString(), 'CUP', { locale }) },
            { label: 'Ganancia Bruta CUP', value: formatMoney(reportData.grossProfitCup.toString(), 'CUP', { locale }) },
            { label: 'Gastos Período CUP', value: formatMoney(reportData.expCup.toString(), 'CUP', { locale }) },
            { label: 'Ganancia Neta CUP', value: formatMoney(reportData.netProfitCup.toString(), 'CUP', { locale }) },
          ],
        },
        {
          title: 'Cuentas por cobrar',
          subtitle: 'Saldos pendientes al corte',
          headers: ['Pedido', 'Cliente', 'Total (CUP)', 'Pagado (CUP)', 'Saldo pendiente (CUP)'],
          rows: reportData.receivables.map((r) => [
            r.order.orderNumber,
            custMap.get(r.order.customerId) ?? 'Cliente',
            d(r.order.totalCup).toNumber(),
            d(r.order.paidCup).toNumber(),
            r.pendingCup.toNumber(),
          ]),
        },
      ]);
      showToast('Reporte Excel exportado offline.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error exportando Excel', 'error');
    }
  };

  const handleExportPdf = () => {
    try {
      exportReportToPdf(`comercia_reporte_${fromDate}_${toDate}`, {
        title: `Comercia — Reporte Comercial (${fromDate} a ${toDate})`,
        subtitle: `Generado sin conexión el ${new Date().toLocaleString(locale)}`,
        headers: ['Pedido', 'Fecha', 'Cliente', 'Total (CUP)', 'Pagado (CUP)', 'Ganancia (CUP)'],
        rows: reportData.periodOrders.map((o) => [
          o.orderNumber,
          o.orderedAt.slice(0, 10),
          custMap.get(o.customerId) ?? 'Cliente',
          formatMoney(o.totalCup, 'CUP', { locale }),
          formatMoney(o.paidCup, 'CUP', { locale }),
          formatMoney(o.profitCupSnapshot, 'CUP', { locale }),
        ]),
        summaryLines: [
          { label: 'Ventas del período', value: formatMoney(reportData.salesCup.toString(), 'CUP', { locale }) },
          { label: 'Ganancia neta', value: formatMoney(reportData.netProfitCup.toString(), 'CUP', { locale }) },
          { label: 'Cuentas por cobrar totales', value: formatMoney(reportData.totalReceivablesCup.toString(), 'CUP', { locale }) },
        ],
      });
      showToast('Reporte PDF descargado.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error exportando PDF', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reportes y exportaciones offline"
        description="Consulta ventas por período, combos más vendidos, cuentas por cobrar y exporta a Excel y PDF sin conexión."
        actions={
          <>
            <button type="button" onClick={handleExportExcel} className={secondaryBtnClass}>
              <FileSpreadsheet className="w-4 h-4" />
              Exportar Excel
            </button>
            <button type="button" onClick={handleExportPdf} className={primaryBtnClass}>
              <FileDown className="w-4 h-4" />
              Exportar PDF
            </button>
          </>
        }
      />

      <div className="flex flex-wrap gap-4 items-end">
        <div>
          <FieldLabel label="Desde" />
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={inputClass} />
        </div>
        <div>
          <FieldLabel label="Hasta" />
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={inputClass} />
        </div>
      </div>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500">Ventas del período</div>
          <div className="mt-1 text-lg font-semibold"><MoneyText value={reportData.salesCup.toString()} currency="CUP" /></div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500">Ganancia bruta</div>
          <div className="mt-1 text-lg font-semibold text-emerald-700 dark:text-emerald-400">
            <MoneyText value={reportData.grossProfitCup.toString()} currency="CUP" />
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500">Ganancia neta</div>
          <div className="mt-1 text-lg font-semibold"><MoneyText value={reportData.netProfitCup.toString()} currency="CUP" /></div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500">Cuentas por cobrar</div>
          <div className="mt-1 text-lg font-semibold text-amber-700 dark:text-amber-400">
            <MoneyText value={reportData.totalReceivablesCup.toString()} currency="CUP" />
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-base font-semibold mb-3">Combos más vendidos del período</h2>
          {reportData.topCombos.length === 0 ? (
            <p className="text-xs text-slate-500">Sin ventas de combos en el rango seleccionado.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {reportData.topCombos.map((c) => (
                <div key={c.name} className="py-2 flex justify-between">
                  <span>{c.name} (<span className="font-mono">{c.qty.toString()}</span> u.)</span>
                  <MoneyText value={c.revenueCup.toString()} currency="CUP" />
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-base font-semibold mb-3">Cuentas por cobrar activas ({reportData.receivables.length})</h2>
          {reportData.receivables.length === 0 ? (
            <p className="text-xs text-slate-500">No hay saldos pendientes de cobro.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {reportData.receivables.map((r) => (
                <div key={r.order.id} className="py-2 flex justify-between">
                  <span>{r.order.orderNumber} · {custMap.get(r.order.customerId) ?? 'Cliente'}</span>
                  <MoneyText value={r.pendingCup.toString()} currency="CUP" className="text-amber-700 dark:text-amber-400 font-semibold" />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
