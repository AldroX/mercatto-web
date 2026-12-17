import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Plus, Receipt } from 'lucide-react';
import Decimal from 'decimal.js';
import { CURRENCIES, CurrencyCode, d } from '../../core/business-engine';
import {
  CashMovementEntity,
  CashRegisterEntity,
  ExpenseEntity,
  OrderEntity,
} from '../../core/database/entities';
import { useServices } from '../../core/di/ServiceContext';
import { useToast } from '../../shared/components/ToastContext';
import {
  FieldLabel,
  inputClass,
  LoadingState,
  ModalDialog,
  MoneyText,
  PageHeader,
  primaryBtnClass,
  secondaryBtnClass,
} from '../../shared/components/UiPrimitives';

export const FinancePage: React.FC = () => {
  const { useCases, settings, notifyDataChanged, dataRevision } = useServices();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [registers, setRegisters] = useState<CashRegisterEntity[]>([]);
  const [movements, setMovements] = useState<CashMovementEntity[]>([]);
  const [expenses, setExpenses] = useState<ExpenseEntity[]>([]);
  const [orders, setOrders] = useState<OrderEntity[]>([]);

  // Expense Modal
  const [expOpen, setExpOpen] = useState(false);
  const [expCat, setExpCat] = useState('Operativo');
  const [expDesc, setExpDesc] = useState('');
  const [expCurr, setExpCurr] = useState<CurrencyCode>('CUP');
  const [expAmt, setExpAmt] = useState('');
  const [expDeduct, setExpDeduct] = useState(true);

  // Cash Adjustment Modal
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjCurr, setAdjCurr] = useState<CurrencyCode>('CUP');
  const [adjType, setAdjType] = useState<'in' | 'out'>('in');
  const [adjAmt, setAdjAmt] = useState('');
  const [adjDesc, setAdjDesc] = useState('');

  // FX Conversion Modal
  const [fxOpen, setFxOpen] = useState(false);
  const [fromCurr, setFromCurr] = useState<CurrencyCode>('USD');
  const [fromAmt, setFromAmt] = useState('');
  const [toCurr, setToCurr] = useState<CurrencyCode>('CUP');
  const [toAmt, setToAmt] = useState('');
  const [fxDesc, setFxDesc] = useState('');

  const load = async () => {
    setLoading(true);
    const [fin, ordData] = await Promise.all([useCases.listFinanceData(), useCases.listOrders()]);
    setRegisters(fin.registers);
    setMovements(fin.movements);
    setExpenses(fin.expenses);
    setOrders(ordData.orders);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, [dataRevision]);

  const summary = useMemo(() => {
    const valid = orders.filter((o) => o.status !== 'cancelled' && o.status !== 'quote');
    const revenueCup = valid.reduce((acc, o) => acc.plus(d(o.totalCup)), new Decimal(0));
    const historicalCostCup = valid.reduce((acc, o) => acc.plus(d(o.historicalCostCupSnapshot)), new Decimal(0));
    const grossProfitCup = valid.reduce((acc, o) => acc.plus(d(o.profitCupSnapshot)), new Decimal(0));
    const totalExpensesCup = expenses.reduce((acc, e) => acc.plus(d(e.amountCup)), new Decimal(0));
    const fxGainLossCup = movements.reduce(
      (acc, m) => (m.fxGainLossCup ? acc.plus(d(m.fxGainLossCup)) : acc),
      new Decimal(0)
    );
    const netProfitCup = grossProfitCup.minus(totalExpensesCup).plus(fxGainLossCup);

    return {
      revenueCup: revenueCup.toString(),
      historicalCostCup: historicalCostCup.toString(),
      grossProfitCup: grossProfitCup.toString(),
      totalExpensesCup: totalExpensesCup.toString(),
      fxGainLossCup: fxGainLossCup.toString(),
      netProfitCup: netProfitCup.toString(),
    };
  }, [orders, expenses, movements]);

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await useCases.registerExpense({
        category: expCat,
        description: expDesc,
        currency: expCurr,
        amount: expAmt,
        deductFromCash: expDeduct,
      });
      setExpOpen(false);
      setExpDesc('');
      setExpAmt('');
      notifyDataChanged();
      await load();
      showToast('Gasto registrado.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error guardando gasto', 'error');
    }
  };

  const handleCashAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await useCases.registerCashAdjustment({
        currency: adjCurr,
        type: adjType,
        amount: adjAmt,
        description: adjDesc,
      });
      setAdjOpen(false);
      setAdjAmt('');
      setAdjDesc('');
      notifyDataChanged();
      await load();
      showToast('Movimiento de caja registrado.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const handleFxConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const fx = await useCases.registerCurrencyConversion({
        fromCurrency: fromCurr,
        fromAmount: fromAmt,
        toCurrency: toCurr,
        toAmountReceived: toAmt,
        description: fxDesc,
      });
      setFxOpen(false);
      setFromAmt('');
      setToAmt('');
      setFxDesc('');
      notifyDataChanged();
      await load();
      showToast(
        `Conversión registrada. Resultado cambiario: ${fx.fxGainLossCup.gte(0) ? '+' : ''}${fx.fxGainLossCup.toFixed(2)} CUP.`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error en conversión', 'error');
    }
  };

  if (loading) return <LoadingState label="Cargando finanzas y cajas..." />;
  const locale = settings?.locale ?? 'es-ES';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Finanzas, caja y resultados"
        description="Controla saldos por moneda, gastos operativos, conversiones cambiarias y ganancia neta real con costos históricos."
        actions={
          <>
            <button type="button" onClick={() => setAdjOpen(true)} className={secondaryBtnClass}>
              Ajuste de caja
            </button>
            <button type="button" onClick={() => setFxOpen(true)} className={secondaryBtnClass}>
              <ArrowLeftRight className="w-4 h-4" />
              Cambio de divisa
            </button>
            <button type="button" onClick={() => setExpOpen(true)} className={primaryBtnClass}>
              <Plus className="w-4 h-4" />
              Registrar gasto
            </button>
          </>
        }
      />

      {/* 4 Currency Cash Registers */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {CURRENCIES.map((curr) => {
          const reg = registers.find((r) => r.currency === curr);
          return (
            <div key={curr} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Caja {curr}</div>
              <div className="mt-1 text-xl font-semibold">
                <MoneyText value={reg?.balance ?? '0'} currency={curr} />
              </div>
            </div>
          );
        })}
      </section>

      {/* Financial Income vs Cost vs Profit Breakdown */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <h2 className="text-base font-semibold mb-4">Estado de resultados (ingresos vs ganancia real)</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 text-sm">
          <div>
            <div className="text-xs text-slate-500">Ingresos por ventas</div>
            <div className="font-semibold mt-1"><MoneyText value={summary.revenueCup} currency="CUP" /></div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Costo histórico vendido</div>
            <div className="font-semibold mt-1"><MoneyText value={summary.historicalCostCup} currency="CUP" /></div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Ganancia bruta</div>
            <div className="font-semibold mt-1 text-emerald-700 dark:text-emerald-400">
              <MoneyText value={summary.grossProfitCup} currency="CUP" />
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Gastos operativos</div>
            <div className="font-semibold mt-1 text-red-600 dark:text-red-400">
              <MoneyText value={summary.totalExpensesCup} currency="CUP" />
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Resultado cambiario (FX)</div>
            <div className={`font-semibold mt-1 ${d(summary.fxGainLossCup).gte(0) ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
              <MoneyText value={summary.fxGainLossCup} currency="CUP" />
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Ganancia neta real</div>
            <div className={`font-semibold mt-1 ${d(summary.netProfitCup).gte(0) ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
              <MoneyText value={summary.netProfitCup} currency="CUP" />
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Cash Movements */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-base font-semibold mb-3">Movimientos de caja ({movements.length})</h2>
          {movements.length === 0 ? (
            <p className="text-xs text-slate-500">Sin movimientos de caja registrados.</p>
          ) : (
            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
              {movements.slice(0, 50).map((m) => {
                const pos = d(m.amount).gte(0);
                return (
                  <div key={m.id} className="border-b border-slate-100 dark:border-slate-800 pb-2 text-xs">
                    <div className="flex justify-between font-medium">
                      <span>{m.description}</span>
                      <span className={`font-mono tabular-nums ${pos ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                        {pos ? '+' : ''}<MoneyText value={m.amount} currency={m.currency} />
                      </span>
                    </div>
                    <div className="text-slate-500 mt-0.5 flex justify-between">
                      <span>{new Date(m.movedAt).toLocaleString(locale)}</span>
                      <span className="font-mono">Saldo: <MoneyText value={m.balanceAfter} currency={m.currency} /></span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Expenses */}
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-base font-semibold mb-3 flex items-center gap-2">
            <Receipt className="w-4 h-4 text-slate-400" />
            Gastos registrados ({expenses.length})
          </h2>
          {expenses.length === 0 ? (
            <p className="text-xs text-slate-500">Sin gastos registrados.</p>
          ) : (
            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
              {expenses.map((e) => (
                <div key={e.id} className="border-b border-slate-100 dark:border-slate-800 pb-2 text-xs flex justify-between gap-2">
                  <div>
                    <div className="font-medium">{e.description}</div>
                    <div className="text-slate-500">{e.category} · {new Date(e.spentAt).toLocaleDateString(locale)}</div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div><MoneyText value={e.amount} currency={e.currency} /></div>
                    <div className="text-slate-500"><MoneyText value={e.amountCup} currency="CUP" /></div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Expense Modal */}
      <ModalDialog open={expOpen} onClose={() => setExpOpen(false)} title="Registrar gasto" maxWidth="sm">
        <form onSubmit={handleSaveExpense} className="space-y-3">
          <div>
            <FieldLabel label="Categoría" />
            <select value={expCat} onChange={(e) => setExpCat(e.target.value)} className={inputClass}>
              <option value="Operativo">Operativo</option>
              <option value="Transporte">Transporte / Mensajería</option>
              <option value="Embalaje">Embalaje</option>
              <option value="Servicios">Servicios / Electricidad / Internet</option>
              <option value="Otros">Otros</option>
            </select>
          </div>
          <div>
            <FieldLabel label="Descripción" required />
            <input value={expDesc} onChange={(e) => setExpDesc(e.target.value)} className={inputClass} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel label="Moneda" />
              <select value={expCurr} onChange={(e) => setExpCurr(e.target.value as CurrencyCode)} className={inputClass}>
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <FieldLabel label="Monto" required />
              <input type="number" step="0.01" min="0.01" value={expAmt} onChange={(e) => setExpAmt(e.target.value)} className={inputClass} required />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={expDeduct} onChange={(e) => setExpDeduct(e.target.checked)} />
            <span>Descontar automáticamente de la caja {expCurr}</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setExpOpen(false)} className={secondaryBtnClass}>Cancelar</button>
            <button type="submit" className={primaryBtnClass}>Guardar gasto</button>
          </div>
        </form>
      </ModalDialog>

      {/* Cash Adjustment Modal */}
      <ModalDialog open={adjOpen} onClose={() => setAdjOpen(false)} title="Movimiento manual de caja" maxWidth="sm">
        <form onSubmit={handleCashAdjust} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel label="Caja" />
              <select value={adjCurr} onChange={(e) => setAdjCurr(e.target.value as CurrencyCode)} className={inputClass}>
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <FieldLabel label="Tipo" />
              <select value={adjType} onChange={(e) => setAdjType(e.target.value as 'in' | 'out')} className={inputClass}>
                <option value="in">Ingreso / Fondo inicial</option>
                <option value="out">Retiro</option>
              </select>
            </div>
          </div>
          <div>
            <FieldLabel label="Monto" required />
            <input type="number" step="0.01" min="0.01" value={adjAmt} onChange={(e) => setAdjAmt(e.target.value)} className={inputClass} required />
          </div>
          <div>
            <FieldLabel label="Concepto" required />
            <input value={adjDesc} onChange={(e) => setAdjDesc(e.target.value)} className={inputClass} required />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAdjOpen(false)} className={secondaryBtnClass}>Cancelar</button>
            <button type="submit" className={primaryBtnClass}>Aplicar</button>
          </div>
        </form>
      </ModalDialog>

      {/* FX Conversion Modal */}
      <ModalDialog open={fxOpen} onClose={() => setFxOpen(false)} title="Conversión entre cajas de monedas" maxWidth="sm">
        <form onSubmit={handleFxConvert} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel label="Entregas" />
              <select value={fromCurr} onChange={(e) => setFromCurr(e.target.value as CurrencyCode)} className={inputClass}>
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <FieldLabel label="Monto entregado" required />
              <input type="number" step="0.01" min="0.01" value={fromAmt} onChange={(e) => setFromAmt(e.target.value)} className={inputClass} required />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel label="Recibes" />
              <select value={toCurr} onChange={(e) => setToCurr(e.target.value as CurrencyCode)} className={inputClass}>
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <FieldLabel label="Monto recibido" required />
              <input type="number" step="0.01" min="0.01" value={toAmt} onChange={(e) => setToAmt(e.target.value)} className={inputClass} required />
            </div>
          </div>
          <div>
            <FieldLabel label="Nota" />
            <input value={fxDesc} onChange={(e) => setFxDesc(e.target.value)} placeholder="Ej. Cambio de efectivo del día" className={inputClass} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFxOpen(false)} className={secondaryBtnClass}>Cancelar</button>
            <button type="submit" className={primaryBtnClass}>Registrar conversión</button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};
