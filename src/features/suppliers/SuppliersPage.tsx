import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { StoreEntity, SupplierEntity } from '../../core/database/entities';
import { useServices } from '../../core/di/ServiceContext';
import { useToast } from '../../shared/components/ToastContext';
import {
  EmptyState,
  FieldLabel,
  inputClass,
  LoadingState,
  ModalDialog,
  PageHeader,
  primaryBtnClass,
  secondaryBtnClass,
} from '../../shared/components/UiPrimitives';

export const SuppliersPage: React.FC = () => {
  const { useCases, notifyDataChanged, dataRevision } = useServices();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [suppliers, setSuppliers] = useState<SupplierEntity[]>([]);
  const [stores, setStores] = useState<StoreEntity[]>([]);
  const [tab, setTab] = useState<'suppliers' | 'stores'>('suppliers');

  const [supOpen, setSupOpen] = useState(false);
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supAddress, setSupAddress] = useState('');

  const [storeOpen, setStoreOpen] = useState(false);
  const [storeName, setStoreName] = useState('');
  const [storeLoc, setStoreLoc] = useState('');
  const [storeSupId, setStoreSupId] = useState('');

  const load = async () => {
    setLoading(true);
    const [sups, st] = await Promise.all([useCases.listSuppliers(), useCases.listStores()]);
    setSuppliers(sups);
    setStores(st);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, [dataRevision]);

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await useCases.saveSupplier({
        name: supName,
        contactName: supContact,
        phone: supPhone,
        address: supAddress,
      });
      setSupName('');
      setSupContact('');
      setSupPhone('');
      setSupAddress('');
      setSupOpen(false);
      notifyDataChanged();
      await load();
      showToast('Proveedor guardado.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error guardando proveedor', 'error');
    }
  };

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await useCases.saveStore({
        name: storeName,
        location: storeLoc,
        supplierId: storeSupId || undefined,
      });
      setStoreName('');
      setStoreLoc('');
      setStoreSupId('');
      setStoreOpen(false);
      notifyDataChanged();
      await load();
      showToast('Comercio guardado.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error guardando comercio', 'error');
    }
  };

  if (loading) return <LoadingState label="Cargando proveedores y comercios..." />;

  const supMap = new Map(suppliers.map((s) => [s.id, s.name]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Proveedores y comercios"
        description="Registra contactos de proveedores y puntos de compra para comparar precios históricos."
        actions={
          tab === 'suppliers' ? (
            <button type="button" onClick={() => setSupOpen(true)} className={primaryBtnClass}>
              <Plus className="w-4 h-4" />
              Nuevo proveedor
            </button>
          ) : (
            <button type="button" onClick={() => setStoreOpen(true)} className={primaryBtnClass}>
              <Plus className="w-4 h-4" />
              Nuevo comercio
            </button>
          )
        }
      />

      <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
        <button
          type="button"
          onClick={() => setTab('suppliers')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md ${
            tab === 'suppliers' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Proveedores ({suppliers.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('stores')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md ${
            tab === 'stores' ? 'bg-white dark:bg-slate-900 shadow-sm' : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          Comercios ({stores.length})
        </button>
      </div>

      {tab === 'suppliers' ? (
        suppliers.length === 0 ? (
          <EmptyState
            title="Sin proveedores registrados"
            description="Agrega tus proveedores para asociarlos a compras reales y comparar condiciones."
            actionLabel="Agregar proveedor"
            onAction={() => setSupOpen(true)}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {suppliers.map((s) => (
              <div key={s.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
                <div className="font-semibold text-slate-900 dark:text-slate-100">{s.name}</div>
                <div className="text-xs text-slate-500">
                  {s.contactName || 'Sin contacto'} · {s.phone || 'Sin teléfono'}
                </div>
                {s.address && <div className="text-xs text-slate-500">{s.address}</div>}
              </div>
            ))}
          </div>
        )
      ) : stores.length === 0 ? (
        <EmptyState
          title="Sin comercios registrados"
          description="Registra tiendas o almacenes donde realizas compras u observaciones de precios."
          actionLabel="Agregar comercio"
          onAction={() => setStoreOpen(true)}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {stores.map((st) => (
            <div key={st.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
              <div className="font-semibold">{st.name}</div>
              <div className="text-xs text-slate-500">
                {st.location || 'Ubicación no especificada'}
                {st.supplierId ? ` · Proveedor: ${supMap.get(st.supplierId) ?? ''}` : ''}
              </div>
            </div>
          ))}
        </div>
      )}

      <ModalDialog open={supOpen} onClose={() => setSupOpen(false)} title="Nuevo proveedor" maxWidth="sm">
        <form onSubmit={handleSaveSupplier} className="space-y-3">
          <div>
            <FieldLabel label="Nombre" required />
            <input value={supName} onChange={(e) => setSupName(e.target.value)} className={inputClass} required />
          </div>
          <div>
            <FieldLabel label="Persona de contacto" />
            <input value={supContact} onChange={(e) => setSupContact(e.target.value)} className={inputClass} />
          </div>
          <div>
            <FieldLabel label="Teléfono" />
            <input value={supPhone} onChange={(e) => setSupPhone(e.target.value)} className={inputClass} />
          </div>
          <div>
            <FieldLabel label="Dirección" />
            <input value={supAddress} onChange={(e) => setSupAddress(e.target.value)} className={inputClass} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSupOpen(false)} className={secondaryBtnClass}>Cancelar</button>
            <button type="submit" className={primaryBtnClass}>Guardar</button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog open={storeOpen} onClose={() => setStoreOpen(false)} title="Nuevo comercio" maxWidth="sm">
        <form onSubmit={handleSaveStore} className="space-y-3">
          <div>
            <FieldLabel label="Nombre del comercio" required />
            <input value={storeName} onChange={(e) => setStoreName(e.target.value)} className={inputClass} required />
          </div>
          <div>
            <FieldLabel label="Ubicación" />
            <input value={storeLoc} onChange={(e) => setStoreLoc(e.target.value)} className={inputClass} />
          </div>
          <div>
            <FieldLabel label="Proveedor asociado (opcional)" />
            <select value={storeSupId} onChange={(e) => setStoreSupId(e.target.value)} className={inputClass}>
              <option value="">Ninguno</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setStoreOpen(false)} className={secondaryBtnClass}>Cancelar</button>
            <button type="submit" className={primaryBtnClass}>Guardar</button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};
