import React from 'react';
import { AlertTriangle, Inbox, Loader2, X } from 'lucide-react';
import { CurrencyCode, formatMoney } from '../../core/business-engine';
import { useServices } from '../../core/di/ServiceContext';

export const MoneyText: React.FC<{
  value: string | number;
  currency: CurrencyCode;
  className?: string;
  decimals?: number;
}> = ({ value, currency, className = '', decimals }) => {
  const { settings } = useServices();
  const locale = settings?.locale ?? 'es-ES';
  return (
    <span className={`font-mono tabular-nums whitespace-nowrap ${className}`}>
      {formatMoney(value, currency, { locale, decimals })}
    </span>
  );
};

export const PageHeader: React.FC<{
  title: string;
  description?: string;
  actions?: React.ReactNode;
}> = ({ title, description, actions }) => (
  <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between pb-5 border-b border-slate-200 dark:border-slate-800">
    <div className="min-w-0">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
        {title}
      </h1>
      {description && (
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
          {description}
        </p>
      )}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, description, actionLabel, onAction }) => (
  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/50 px-6 py-12 text-center">
    <Inbox className="w-9 h-9 text-slate-400 dark:text-slate-500 mb-3" aria-hidden="true" />
    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-md">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-5 inline-flex items-center justify-center rounded-lg bg-[#0F4C5C] dark:bg-[#2294B2] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#0B3A46] dark:hover:bg-[#1C7C96] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F4C5C]"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

export const LoadingState: React.FC<{ label?: string }> = ({ label = 'Cargando datos locales...' }) => (
  <div className="flex items-center justify-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-12 text-sm text-slate-600 dark:text-slate-400">
    <Loader2 className="w-5 h-5 animate-spin text-[#0F4C5C] dark:text-[#2294B2]" aria-hidden="true" />
    <span>{label}</span>
  </div>
);

export const ErrorBanner: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div
    role="alert"
    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-4 text-sm text-red-800 dark:text-red-200"
  >
    <div className="flex items-start gap-2.5">
      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
      <span>{message}</span>
    </div>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="rounded-lg border border-red-300 dark:border-red-800 px-3 py-1.5 text-xs font-medium hover:bg-red-100 dark:hover:bg-red-900/40 whitespace-nowrap shrink-0"
      >
        Reintentar
      </button>
    )}
  </div>
);

export const ModalDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl';
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, maxWidth = 'lg', children }) => {
  if (!open) return null;
  const widthClass =
    maxWidth === 'sm'
      ? 'max-w-md'
      : maxWidth === 'md'
        ? 'max-w-xl'
        : maxWidth === 'xl'
          ? 'max-w-4xl'
          : 'max-w-2xl';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[1px] p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
    >
      <div
        className={`w-full ${widthClass} rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg my-auto max-h-[92vh] flex flex-col`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-5 py-4">
          <div className="min-w-0">
            <h2 id="modal-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-[#0F4C5C]"
            aria-label="Cerrar diálogo"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
};

export const ConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ open, title, message, confirmLabel = 'Confirmar', danger = false, onConfirm, onCancel }) => (
  <ModalDialog open={open} onClose={onCancel} title={title} maxWidth="sm">
    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{message}</p>
    <div className="mt-6 flex items-center justify-end gap-2">
      <button
        type="button"
        onClick={onCancel}
        className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
      >
        Cancelar
      </button>
      <button
        type="button"
        onClick={onConfirm}
        className={`rounded-lg px-4 py-2 text-sm font-medium text-white whitespace-nowrap shrink-0 ${
          danger
            ? 'bg-red-600 hover:bg-red-700'
            : 'bg-[#0F4C5C] dark:bg-[#2294B2] hover:bg-[#0B3A46]'
        }`}
      >
        {confirmLabel}
      </button>
    </div>
  </ModalDialog>
);

export const FieldLabel: React.FC<{
  htmlFor?: string;
  label: string;
  hint?: string;
  required?: boolean;
}> = ({ htmlFor, label, hint, required }) => (
  <label htmlFor={htmlFor} className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
    <span>{label}</span>
    {required && <span className="text-red-600 ml-0.5" aria-hidden="true">*</span>}
    {hint && <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">({hint})</span>}
  </label>
);

export const inputClass =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#0F4C5C] dark:focus:border-[#2294B2] focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20 dark:focus:ring-[#2294B2]/20';

export const primaryBtnClass =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F4C5C] dark:bg-[#2294B2] px-4 py-2 text-sm font-medium text-white hover:bg-[#0B3A46] dark:hover:bg-[#1C7C96] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F4C5C]';

export const secondaryBtnClass =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F4C5C]';
