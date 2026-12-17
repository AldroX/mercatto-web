import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { CurrencyCode, d, formatMoney, PriceImpactItem } from '../../core/business-engine';
import { ExchangeRateEntity } from '../../core/database/entities';
import { useServices } from '../../core/di/ServiceContext';
import { ChartCanvas } from '../../shared/components/ChartCanvas';
import {
  FieldLabel,
  inputClass,
  LoadingState,
  MoneyText,
  PageHeader,
  primaryBtnClass,
  secondaryBtnClass,
} from '../../shared/components/UiPrimitives';
import { useToast } from '../../shared/components/ToastContext';

export const RatesPage: React.FC = () => {
  const { useCases, settings, refreshSettings, notifyDataChanged, dataRevision } = useServices();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [ratesHistory, setRatesHistory] = useState<ExchangeRateEntity[]>([]);
  const [currency, setCurrency] = useState<Exclude<CurrencyCode, 'CUP'>>('USD');
  const [rateValue, setRateValue] = useState('320');
  const [effectiveAt, setEffectiveAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [notes, setNotes] = useState('');
  const [recalculateAuto, setRecalculateAuto] = useState(true);
  const [surchargeInput, setSurchargeInput] = useState(settings?.cupUsdSurcharge ?? '0');
  const [impactList, setImpactList] = useState<PriceImpactItem[] | null>(null);
  const [saving, setSaving] = useState(false);

  const loadRates = async () => {
    setLoading(true);
    const [hist, active] = await Promise.all([useCases.listRates(), useCases.getActiveRates()]);
    setRatesHistory(hist);
    setRateValue(active[currency].toString());
    setSurchargeInput(settings?.cupUsdSurcharge ?? '0');
    setLoading(false);
  };

  useEffect(() => {
    loadRates();
  }, [dataRevision]);

  useEffect(() => {
    // Preload previous value when switching target currency
    const latest = ratesHistory.find((r) => r.currency === currency);
    if (latest) setRateValue(latest.rateToCup);
  }, [currency, ratesHistory]);

  const handleSimulateImpact = async () => {
    try {
      const impact = await useCases.previewRateImpact(
        { [currency]: rateValue },
        surchargeInput
      );
      setImpactList(impact);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error simulando impacto', 'error');
    }
  };

  const handleSaveRate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (surchargeInput !== settings?.cupUsdSurcharge) {
        await useCases.updateSettings({ cupUsdSurcharge: surchargeInput || '0' });
        await refreshSettings();
      }
      const res = await useCases.addExchangeRate({
        currency,
        rateToCup: rateValue,
        effectiveAt: new Date(effectiveAt).toISOString(),
        notes,
        recalculateAutoPrices: recalculateAuto,
      });
      setImpactList(null);
      setNotes('');
      notifyDataChanged();
      await loadRates();
      showToast(
        recalculateAuto
          ? `Tasa ${currency}/CUP guardada. Recalculados ${res.updatedProducts} productos y ${res.updatedCombos} combos automáticos.`
          : `Tasa ${currency}/CUP guardada sin recalcular precios.`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No se pudo guardar la tasa', 'error');
    } finally {
      setSaving(false);
    }
  };

  const chartConfig = useMemo(() => {
    const ordered = [...ratesHistory]
      .filter((r) => r.currency === currency)
      .sort((a, b) => Date.parse(a.effectiveAt) - Date.parse(b.effectiveAt));
    return {
      type: 'line' as const,
      data: {
        labels: ordered.map((r) => new Date(r.effectiveAt).toLocaleDateString(settings?.locale ?? 'es-ES')),
        datasets: [
          {
            label: `${currency} / CUP`,
            data: ordered.map((r) => d(r.rateToCup).toNumber()),
            borderColor: '#0F4C5C',
            backgroundColor: 'rgba(15, 76, 92, 0.12)',
            tension: 0.25,
            fill: true,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
      },
    };
  }, [ratesHistory, currency, settings]);

  if (loading) return <LoadingState label="Cargando historial de tasas..." />;

  const locale = settings?.locale ?? 'es-ES';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tasas de cambio y regla CUP"
        description="Registra USD, EUR y USDT frente a CUP, configura el recargo comercial y simula el impacto antes de recalcular precios automáticos."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSaveRate}
          className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <h2 className="text-base font-semibold">Actualizar tasa vigente</h2>

          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['USD', 'EUR', 'USDT'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCurrency(c)}
                className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  currency === c
                    ? 'bg-white dark:bg-slate-900 text-[#0F4C5C] dark:text-[#58C4E0] shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <FieldLabel htmlFor="rate-val" label={`Tasa 1 ${currency} en CUP`} required />
              <input
                id="rate-val"
                type="number"
                step="0.0001"
                min="0.0001"
                value={rateValue}
                onChange={(e) => setRateValue(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
                required
              />
            </div>

            <div>
              <FieldLabel htmlFor="surcharge-val" label="Recargo CUP por USD" hint="Regla CUP" />
              <input
                id="surcharge-val"
                type="number"
                step="0.01"
                value={surchargeInput}
                onChange={(e) => setSurchargeInput(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
          </div>

          <div>
            <FieldLabel htmlFor="rate-date" label="Fecha y hora de vigencia" required />
            <input
              id="rate-date"
              type="datetime-local"
              value={effectiveAt}
              onChange={(e) => setEffectiveAt(e.target.value)}
              className={inputClass}
              required
            />
          </div>

          <div>
            <FieldLabel htmlFor="rate-notes" label="Nota o referencia" />
            <input
              id="rate-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Mercado informal / referencia del día"
              className={inputClass}
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={recalculateAuto}
              onChange={(e) => setRecalculateAuto(e.target.checked)}
              className="mt-0.5 rounded border-slate-300"
            />
            <span>
              Recalcular precios automáticos de productos y combos al guardar (conservando precios manuales, costos históricos y pedidos confirmados).
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button type="button" onClick={handleSimulateImpact} className={secondaryBtnClass}>
              Simular impacto
            </button>
            <button type="submit" disabled={saving} className={primaryBtnClass}>
              <RefreshCw className="w-4 h-4" />
              {saving ? 'Guardando...' : 'Guardar tasa'}
            </button>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Fórmula inicial CUP: Precio USD × (Tasa USD/CUP + Recargo CUP).
          </p>
        </form>

        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold">Evolución {currency} / CUP</h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {ratesHistory.filter((r) => r.currency === currency).length} registros
            </span>
          </div>
          <ChartCanvas config={chartConfig} height={260} ariaLabel={`Evolución histórica de tasa ${currency}`} />
        </div>
      </div>

      {/* Simulation Impact Diff */}
      {impactList && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">
              Simulación de impacto en precios ({impactList.filter((i) => i.changed).length} afectados)
            </h2>
            <button
              type="button"
              onClick={() => setImpactList(null)}
              className="text-xs text-slate-500 hover:underline"
            >
              Ocultar
            </button>
          </div>
          {impactList.length === 0 ? (
            <p className="text-sm text-slate-500">No hay productos o combos activos para simular.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                    <th className="py-2 pr-4">Elemento</th>
                    <th className="py-2 pr-4">Modo</th>
                    <th className="py-2 pr-4 text-right">Antes (CUP)</th>
                    <th className="py-2 pr-4 text-right">Después (CUP)</th>
                    <th className="py-2 text-right">Diferencia</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {impactList.map((row) => (
                    <tr key={`${row.entityType}-${row.id}`}>
                      <td className="py-2.5 pr-4 font-medium">
                        {row.name}{' '}
                        <span className="text-xs font-normal text-slate-500">
                          · {row.entityType === 'combo' ? 'Combo' : 'Producto'}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-slate-500">
                        {row.isManualPrice ? 'Manual (protegido)' : 'Automático'}
                      </td>
                      <td className="py-2.5 pr-4 text-right">
                        <MoneyText value={row.beforeCup.toString()} currency="CUP" />
                      </td>
                      <td className="py-2.5 pr-4 text-right">
                        <MoneyText value={row.afterCup.toString()} currency="CUP" />
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono tabular-nums ${
                          row.deltaCup.gt(0)
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : row.deltaCup.lt(0)
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-slate-400'
                        }`}
                      >
                        {row.deltaCup.gt(0) ? '+' : ''}
                        {formatMoney(row.deltaCup.toString(), 'CUP', { locale })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Historical Rates Table */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <h2 className="text-base font-semibold mb-3">Historial de tasas registradas</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-2 pr-4">Moneda</th>
                <th className="py-2 pr-4 text-right">Valor (CUP)</th>
                <th className="py-2 pr-4">Vigencia</th>
                <th className="py-2">Nota</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {ratesHistory.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 pr-4 font-semibold">{r.currency}</td>
                  <td className="py-2.5 pr-4 text-right">
                    <MoneyText value={r.rateToCup} currency="CUP" />
                  </td>
                  <td className="py-2.5 pr-4 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400">
                    {new Date(r.effectiveAt).toLocaleString(locale)}
                  </td>
                  <td className="py-2.5 text-slate-600 dark:text-slate-400">{r.notes || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
