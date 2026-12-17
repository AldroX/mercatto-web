import React, { useEffect, useState } from 'react';
import { Download, HardDrive, RefreshCw, ShieldAlert, Upload } from 'lucide-react';
import {
  CURRENCIES,
  CurrencyRoundingMap,
  ProfitCalculationMode,
  RoundingMode,
  RoundingStep,
} from '../../core/business-engine';
import { exportDatabaseZipBackup, restoreDatabaseFromZipBackup } from '../../core/backup/zipBackup';
import { triggerDownload } from '../../core/export/reportsExport';
import { useServices } from '../../core/di/ServiceContext';
import { useToast } from '../../shared/components/ToastContext';
import {
  ConfirmDialog,
  FieldLabel,
  inputClass,
  LoadingState,
  PageHeader,
  primaryBtnClass,
  secondaryBtnClass,
} from '../../shared/components/UiPrimitives';

export const SettingsPage: React.FC = () => {
  const { db, useCases, settings, refreshSettings, storageStatus, notifyDataChanged } = useServices();
  const { showToast } = useToast();

  const [cupSurcharge, setCupSurcharge] = useState('0');
  const [defProdPct, setDefProdPct] = useState('25');
  const [minProdPct, setMinProdPct] = useState('25');
  const [defComboPct, setDefComboPct] = useState('28');
  const [minComboPct, setMinComboPct] = useState('25');
  const [profitMode, setProfitMode] = useState<ProfitCalculationMode>('markup');
  const [minCompSavings, setMinCompSavings] = useState('5');
  const [maxAgeDays, setMaxAgeDays] = useState(15);
  const [locale, setLocale] = useState<'es-ES' | 'en-US'>('es-ES');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [roundingRules, setRoundingRules] = useState<CurrencyRoundingMap | null>(null);
  const [saving, setSaving] = useState(false);

  const [pendingZip, setPendingZip] = useState<File | null>(null);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setCupSurcharge(settings.cupUsdSurcharge);
    setDefProdPct(settings.defaultProductProfitPct);
    setMinProdPct(settings.minProductProfitPct);
    setDefComboPct(settings.defaultComboProfitPct);
    setMinComboPct(settings.minComboProfitPct);
    setProfitMode(settings.profitMode);
    setMinCompSavings(settings.minCompetitorSavingsPct);
    setMaxAgeDays(settings.competitorMaxAgeDays);
    setLocale(settings.locale);
    setTheme(settings.theme);
    setRoundingRules(settings.roundingRules);
  }, [settings]);

  if (!settings || !roundingRules) return <LoadingState label="Cargando configuración..." />;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await useCases.updateSettings({
        cupUsdSurcharge: cupSurcharge || '0',
        defaultProductProfitPct: defProdPct,
        minProductProfitPct: minProdPct,
        defaultComboProfitPct: defComboPct,
        minComboProfitPct: minComboPct,
        profitMode,
        minCompetitorSavingsPct: minCompSavings,
        competitorMaxAgeDays: Number(maxAgeDays),
        roundingRules,
        locale,
        theme,
      });
      await refreshSettings();
      showToast('Configuración comercial guardada.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error guardando ajustes', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRecalcAll = async () => {
    try {
      const res = await useCases.recalculateAllAutomaticPrices();
      notifyDataChanged();
      showToast(
        `Recalculados ${res.updatedProducts} productos y ${res.updatedCombos} combos automáticos.`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error recalculando', 'error');
    }
  };

  const handleExportZip = async () => {
    try {
      const { blob, filename } = await exportDatabaseZipBackup(db);
      triggerDownload(blob, filename);
      await refreshSettings();
      showToast(`Respaldo ZIP exportado: ${filename}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error generando respaldo ZIP', 'error');
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingZip) return;
    setRestoring(true);
    try {
      const res = await restoreDatabaseFromZipBackup(db, pendingZip);
      setPendingZip(null);
      await refreshSettings();
      notifyDataChanged();
      showToast(
        `Respaldo restaurado (${res.restoredManifest.recordCounts.products} productos).`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al restaurar respaldo ZIP', 'error');
    } finally {
      setRestoring(false);
    }
  };

  const usageMb = storageStatus?.usageBytes ? (storageStatus.usageBytes / (1024 * 1024)).toFixed(2) : null;
  const quotaMb = storageStatus?.quotaBytes ? (storageStatus.quotaBytes / (1024 * 1024)).toFixed(0) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ajustes y respaldos ZIP"
        description="Reglas comerciales, redondeos por moneda, tema visual y respaldo/restauración offline con verificación SHA-256."
      />

      <form onSubmit={handleSave} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Reglas comerciales y formato</h2>
          <button type="button" onClick={handleRecalcAll} className={secondaryBtnClass}>
            <RefreshCw className="w-4 h-4" />
            Recalcular precios automáticos
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <FieldLabel label="Recargo CUP por USD" />
            <input type="number" step="0.01" value={cupSurcharge} onChange={(e) => setCupSurcharge(e.target.value)} className={`${inputClass} font-mono`} />
          </div>
          <div>
            <FieldLabel label="Ganancia prod. predeterminada (%)" />
            <input type="number" step="0.01" value={defProdPct} onChange={(e) => setDefProdPct(e.target.value)} className={`${inputClass} font-mono`} />
          </div>
          <div>
            <FieldLabel label="Ganancia mínima producto (%)" />
            <input type="number" step="0.01" value={minProdPct} onChange={(e) => setMinProdPct(e.target.value)} className={`${inputClass} font-mono`} />
          </div>
          <div>
            <FieldLabel label="Ganancia combo predeterminada (%)" />
            <input type="number" step="0.01" value={defComboPct} onChange={(e) => setDefComboPct(e.target.value)} className={`${inputClass} font-mono`} />
          </div>
          <div>
            <FieldLabel label="Ganancia mínima combo (%)" />
            <input type="number" step="0.01" value={minComboPct} onChange={(e) => setMinComboPct(e.target.value)} className={`${inputClass} font-mono`} />
          </div>
          <div>
            <FieldLabel label="Fórmula de ganancia objetivo" />
            <select value={profitMode} onChange={(e) => setProfitMode(e.target.value as ProfitCalculationMode)} className={inputClass}>
              <option value="markup">Markup (% sobre costo)</option>
              <option value="margin">Margen (% sobre precio venta)</option>
            </select>
          </div>
          <div>
            <FieldLabel label="Ahorro mínimo vs competencia (%)" />
            <input type="number" step="0.1" value={minCompSavings} onChange={(e) => setMinCompSavings(e.target.value)} className={`${inputClass} font-mono`} />
          </div>
          <div>
            <FieldLabel label="Antigüedad máx. referencias (días)" />
            <input type="number" min="1" value={maxAgeDays} onChange={(e) => setMaxAgeDays(Number(e.target.value))} className={`${inputClass} font-mono`} />
          </div>
          <div>
            <FieldLabel label="Formato regional y tema" />
            <div className="grid grid-cols-2 gap-2">
              <select value={locale} onChange={(e) => setLocale(e.target.value as 'es-ES' | 'en-US')} className={inputClass}>
                <option value="es-ES">Español</option>
                <option value="en-US">US (coma miles)</option>
              </select>
              <select value={theme} onChange={(e) => setTheme(e.target.value as 'light' | 'dark')} className={inputClass}>
                <option value="light">Claro</option>
                <option value="dark">Oscuro</option>
              </select>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
          <h3 className="text-sm font-semibold mb-3">Redondeos comerciales por moneda</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {CURRENCIES.map((curr) => (
              <div key={curr} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                <div className="text-xs font-semibold">{curr}</div>
                <select
                  value={roundingRules[curr].step}
                  onChange={(e) =>
                    setRoundingRules((prev) =>
                      prev ? { ...prev, [curr]: { ...prev[curr], step: e.target.value as RoundingStep } } : prev
                    )
                  }
                  className={inputClass}
                  aria-label={`Paso de redondeo ${curr}`}
                >
                  <option value="none">Exacto (2 dec.)</option>
                  <option value="0.01">0.01</option>
                  <option value="0.1">0.10</option>
                  <option value="1">1</option>
                  <option value="5">Múltiplos de 5</option>
                  <option value="10">Múltiplos de 10</option>
                  <option value="50">Múltiplos de 50</option>
                  <option value="100">Múltiplos de 100</option>
                </select>
                <select
                  value={roundingRules[curr].mode}
                  onChange={(e) =>
                    setRoundingRules((prev) =>
                      prev ? { ...prev, [curr]: { ...prev[curr], mode: e.target.value as RoundingMode } } : prev
                    )
                  }
                  className={inputClass}
                  aria-label={`Modo de redondeo ${curr}`}
                >
                  <option value="up">Hacia arriba</option>
                  <option value="nearest">Al más cercano</option>
                  <option value="down">Hacia abajo</option>
                </select>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className={primaryBtnClass}>
            {saving ? 'Guardando...' : 'Guardar configuración'}
          </button>
        </div>
      </form>

      {/* Backups ZIP */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Respaldos portables ZIP (datos + imágenes)</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {settings.lastBackupAt
                ? `Último respaldo exportado: ${new Date(settings.lastBackupAt).toLocaleString(locale)}`
                : 'Aún no has exportado ningún respaldo.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={handleExportZip} className={primaryBtnClass}>
              <Download className="w-4 h-4" />
              Exportar respaldo ZIP
            </button>
            <label className={`${secondaryBtnClass} cursor-pointer`}>
              <Upload className="w-4 h-4" />
              Restaurar desde ZIP
              <input
                type="file"
                accept=".zip,application/zip"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) setPendingZip(file);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex items-start gap-2.5">
            <HardDrive className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" />
            <div>
              <div className="font-medium text-slate-800 dark:text-slate-200">Estado del almacenamiento local</div>
              <p className="mt-0.5">
                Persistencia garantizada por el navegador:{' '}
                <strong>{storageStatus?.persisted ? 'Concedida' : 'Estándar (no garantizada)'}</strong>
                {usageMb && quotaMb ? ` · Uso: ${usageMb} MB / ${quotaMb} MB` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
            <div>
              <div className="font-medium text-slate-800 dark:text-slate-200">Alcance y limitaciones del navegador</div>
              <p className="mt-0.5">
                Todos los datos viven exclusivamente en IndexedDB de este navegador y perfil (sin nube ni servidor). Limpiar los datos del sitio o cambiar de dispositivo requiere exportar e importar un respaldo ZIP.
              </p>
            </div>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={!!pendingZip}
        title="Confirmar restauración de respaldo ZIP"
        message={`Se validará la estructura y hashes SHA-256 de "${pendingZip?.name ?? ''}". Si ocurre cualquier error, tus datos actuales permanecerán intactos. ¿Deseas continuar?`}
        confirmLabel={restoring ? 'Restaurando...' : 'Restaurar respaldo'}
        danger
        onConfirm={handleConfirmRestore}
        onCancel={() => setPendingZip(null)}
      />
    </div>
  );
};
