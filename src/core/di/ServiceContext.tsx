import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  ComerciaDatabase,
  initializeDatabaseDefaults,
  requestPersistentStorageAndCheckQuota,
  StorageStatusInfo,
} from '../database/db';
import { AppSettings } from '../database/entities';
import { CommercialUseCases } from '../domain/use-cases';

interface ServiceContainer {
  db: ComerciaDatabase;
  useCases: CommercialUseCases;
  ready: boolean;
  initError: string | null;
  storageStatus: StorageStatusInfo | null;
  settings: AppSettings | null;
  refreshSettings: () => Promise<void>;
  dataRevision: number;
  notifyDataChanged: () => void;
}

const ServiceContext = createContext<ServiceContainer | null>(null);

export const ServiceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const db = useMemo(() => new ComerciaDatabase(), []);
  const useCases = useMemo(() => new CommercialUseCases(db), [db]);

  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [storageStatus, setStorageStatus] = useState<StorageStatusInfo | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [dataRevision, setDataRevision] = useState(0);

  const refreshSettings = async () => {
    const loaded = await useCases.getSettings();
    setSettings(loaded);
    if (loaded.theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  };

  const notifyDataChanged = () => {
    setDataRevision((r) => r + 1);
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await db.open();
        await initializeDatabaseDefaults(db);
        const [loadedSettings, quota] = await Promise.all([
          useCases.getSettings(),
          requestPersistentStorageAndCheckQuota(),
        ]);
        if (!mounted) return;
        setSettings(loadedSettings);
        setStorageStatus(quota);
        if (loadedSettings.theme === 'dark') {
          document.documentElement.classList.add('dark');
        } else {
          document.documentElement.classList.remove('dark');
        }
        setReady(true);
      } catch (err) {
        if (!mounted) return;
        setInitError(err instanceof Error ? err.message : 'Error inicializando base de datos local.');
      }
    })();

    return () => {
      mounted = false;
    };
  }, [db, useCases]);

  const value = useMemo<ServiceContainer>(
    () => ({
      db,
      useCases,
      ready,
      initError,
      storageStatus,
      settings,
      refreshSettings,
      dataRevision,
      notifyDataChanged,
    }),
    [db, useCases, ready, initError, storageStatus, settings, dataRevision]
  );

  return <ServiceContext.Provider value={value}>{children}</ServiceContext.Provider>;
};

export function useServices(): ServiceContainer {
  const ctx = useContext(ServiceContext);
  if (!ctx) throw new Error('useServices debe usarse dentro de ServiceProvider.');
  return ctx;
}
