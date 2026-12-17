import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { ComerciaDatabase, initializeDatabaseDefaults } from '../../database/db';
import { CommercialUseCases } from '../../domain/use-cases';
import { exportDatabaseZipBackup, restoreDatabaseFromZipBackup } from '../zipBackup';

describe('Respaldos ZIP e Integridad SHA-256', () => {
  it('exporta respaldo ZIP con manifest e integridad y restaura en base limpia', async () => {
    const db1 = new ComerciaDatabase(`backup_src_${crypto.randomUUID()}`);
    await db1.open();
    await initializeDatabaseDefaults(db1);
    const uc1 = new CommercialUseCases(db1);
    const cats = await uc1.listCategories();

    await uc1.saveProduct({
      name: 'Aceite 1L',
      categoryId: cats[0].id,
      unit: 'l',
      isBasicProduct: true,
      costStrategy: 'manual',
      manualCostUsd: '2.5',
      targetProfitPct: '25',
      isManualPrice: false,
      minStock: '3',
      initialStock: '10',
    });

    const { blob, manifest } = await exportDatabaseZipBackup(db1);
    expect(manifest.recordCounts.products).toBe(1);
    expect(manifest.sha256Database).toMatch(/^[a-f0-9]{64}$/);

    // Restore into a second isolated DB
    const db2 = new ComerciaDatabase(`backup_dst_${crypto.randomUUID()}`);
    await db2.open();
    await initializeDatabaseDefaults(db2);

    const file = new File([blob], 'respaldo.zip', { type: 'application/zip' });
    const res = await restoreDatabaseFromZipBackup(db2, file);
    expect(res.restoredManifest.recordCounts.products).toBe(1);

    const uc2 = new CommercialUseCases(db2);
    const restoredProds = await uc2.listProducts();
    expect(restoredProds).toHaveLength(1);
    expect(restoredProds[0].name).toBe('Aceite 1L');
  });
});
