import JSZip from 'jszip';
import { ComerciaDatabase, SCHEMA_VERSION } from '../database/db';
import { ImageAssetEntity } from '../database/entities';

export const APP_VERSION = '1.0.0';

export interface BackupManifest {
  appName: string;
  appVersion: string;
  schemaVersion: number;
  backupId: string;
  exportedAt: string;
  recordCounts: Record<string, number>;
  sha256Database: string;
  imageHashes: Record<string, string>;
}

async function sha256Hex(data: ArrayBuffer | Uint8Array | string): Promise<string> {
  const bytes =
    typeof data === 'string'
      ? new TextEncoder().encode(data)
      : data instanceof Uint8Array
        ? data
        : new Uint8Array(data);
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function extFromMime(mime: string): string {
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('png')) return 'png';
  return 'jpg';
}

export async function exportDatabaseZipBackup(db: ComerciaDatabase): Promise<{
  blob: Blob;
  filename: string;
  manifest: BackupManifest;
}> {
  const zip = new JSZip();

  // Consistent read transaction across all collections
  const snapshot = await db.transaction('r', db.tables, async () => {
    const [
      settings,
      exchangeRates,
      categories,
      images,
      products,
      suppliers,
      stores,
      purchases,
      purchaseItems,
      purchasePrices,
      competitors,
      competitorPrices,
      combos,
      comboItems,
      stocks,
      stockMovements,
      customers,
      deliveryZones,
      orders,
      orderItems,
      payments,
      expenses,
      cashRegisters,
      cashMovements,
      auditLogs,
    ] = await Promise.all([
      db.settings.toArray(),
      db.exchangeRates.toArray(),
      db.categories.toArray(),
      db.images.toArray(),
      db.products.toArray(),
      db.suppliers.toArray(),
      db.stores.toArray(),
      db.purchases.toArray(),
      db.purchaseItems.toArray(),
      db.purchasePrices.toArray(),
      db.competitors.toArray(),
      db.competitorPrices.toArray(),
      db.combos.toArray(),
      db.comboItems.toArray(),
      db.stocks.toArray(),
      db.stockMovements.toArray(),
      db.customers.toArray(),
      db.deliveryZones.toArray(),
      db.orders.toArray(),
      db.orderItems.toArray(),
      db.payments.toArray(),
      db.expenses.toArray(),
      db.cashRegisters.toArray(),
      db.cashMovements.toArray(),
      db.auditLogs.toArray(),
    ]);

    return {
      settings,
      exchangeRates,
      categories,
      imagesMeta: images.map(({ blob: _b, ...meta }) => meta),
      images,
      products,
      suppliers,
      stores,
      purchases,
      purchaseItems,
      purchasePrices,
      competitors,
      competitorPrices,
      combos,
      comboItems,
      stocks,
      stockMovements,
      customers,
      deliveryZones,
      orders,
      orderItems,
      payments,
      expenses,
      cashRegisters,
      cashMovements,
      auditLogs,
    };
  });

  const { images, ...dbPayload } = snapshot;
  const dbJson = JSON.stringify(dbPayload, null, 2);
  const sha256Database = await sha256Hex(dbJson);
  zip.file('database.json', dbJson);

  const imageHashes: Record<string, string> = {};
  for (const img of images) {
    const folder = img.ownerType === 'category' ? 'images/categories' : 'images/products';
    const path = `${folder}/${img.id}.${extFromMime(img.mimeType)}`;
    const buf = await img.blob.arrayBuffer();
    imageHashes[path] = await sha256Hex(buf);
    zip.file(path, buf);
  }

  const exportedAt = new Date().toISOString();
  const manifest: BackupManifest = {
    appName: 'Comercia',
    appVersion: APP_VERSION,
    schemaVersion: SCHEMA_VERSION,
    backupId: crypto.randomUUID(),
    exportedAt,
    recordCounts: {
      products: snapshot.products.length,
      combos: snapshot.combos.length,
      purchases: snapshot.purchases.length,
      orders: snapshot.orders.length,
      customers: snapshot.customers.length,
      stockMovements: snapshot.stockMovements.length,
      images: images.length,
    },
    sha256Database,
    imageHashes,
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const dateTag = exportedAt.slice(0, 10);
  const filename = `comercia_respaldo_${dateTag}.zip`;

  // Persist lastBackupAt
  const currentSettings = await db.settings.get('default');
  if (currentSettings) {
    await db.settings.update('default', { lastBackupAt: exportedAt, updatedAt: exportedAt });
  }

  return { blob, filename, manifest };
}

export async function restoreDatabaseFromZipBackup(
  db: ComerciaDatabase,
  file: File
): Promise<{ restoredManifest: BackupManifest; safetyBackupBlob: Blob }> {
  // 1. Create a safety backup of current active data before attempting restore
  const safety = await exportDatabaseZipBackup(db);

  // 2. Load & validate ZIP structure
  const zip = await JSZip.loadAsync(file);
  const manifestFile = zip.file('manifest.json');
  const dbFile = zip.file('database.json');

  if (!manifestFile || !dbFile) {
    throw new Error('Archivo ZIP inválido: falta manifest.json o database.json.');
  }

  const manifest = JSON.parse(await manifestFile.async('string')) as BackupManifest;
  if (!manifest.schemaVersion || manifest.schemaVersion > SCHEMA_VERSION) {
    throw new Error(
      `Versión de esquema incompatible (${manifest.schemaVersion}). Versión soportada: <= ${SCHEMA_VERSION}.`
    );
  }

  const dbJson = await dbFile.async('string');
  const computedHash = await sha256Hex(dbJson);
  if (manifest.sha256Database && computedHash !== manifest.sha256Database) {
    throw new Error('Error de integridad: el hash SHA-256 de database.json no coincide.');
  }

  const payload = JSON.parse(dbJson);
  if (!Array.isArray(payload.settings) || !Array.isArray(payload.products)) {
    throw new Error('Estructura de database.json corrupta o incompleta.');
  }

  // 3. Reconstruct image Blobs and verify their hashes
  const restoredImages: ImageAssetEntity[] = [];
  const imagesMeta = (payload.imagesMeta ?? []) as Array<Omit<ImageAssetEntity, 'blob'>>;
  for (const meta of imagesMeta) {
    const folder = meta.ownerType === 'category' ? 'images/categories' : 'images/products';
    const path = `${folder}/${meta.id}.${extFromMime(meta.mimeType)}`;
    const imgEntry = zip.file(path);
    if (!imgEntry) {
      throw new Error(`Falta imagen referenciada en el respaldo: ${path}`);
    }
    const buf = await imgEntry.async('arraybuffer');
    if (manifest.imageHashes?.[path]) {
      const imgHash = await sha256Hex(buf);
      if (imgHash !== manifest.imageHashes[path]) {
        throw new Error(`Hash de integridad inválido para imagen ${path}.`);
      }
    }
    restoredImages.push({
      ...meta,
      blob: new Blob([buf], { type: meta.mimeType }),
    });
  }

  // 4. Transactional restore (all-or-nothing inside IndexedDB)
  try {
    await db.transaction('rw', db.tables, async () => {
      await Promise.all(db.tables.map((t) => t.clear()));
      if (payload.settings?.length) await db.settings.bulkPut(payload.settings);
      if (payload.exchangeRates?.length) await db.exchangeRates.bulkPut(payload.exchangeRates);
      if (payload.categories?.length) await db.categories.bulkPut(payload.categories);
      if (restoredImages.length) await db.images.bulkPut(restoredImages);
      if (payload.products?.length) await db.products.bulkPut(payload.products);
      if (payload.suppliers?.length) await db.suppliers.bulkPut(payload.suppliers);
      if (payload.stores?.length) await db.stores.bulkPut(payload.stores);
      if (payload.purchases?.length) await db.purchases.bulkPut(payload.purchases);
      if (payload.purchaseItems?.length) await db.purchaseItems.bulkPut(payload.purchaseItems);
      if (payload.purchasePrices?.length) await db.purchasePrices.bulkPut(payload.purchasePrices);
      if (payload.competitors?.length) await db.competitors.bulkPut(payload.competitors);
      if (payload.competitorPrices?.length) await db.competitorPrices.bulkPut(payload.competitorPrices);
      if (payload.combos?.length) await db.combos.bulkPut(payload.combos);
      if (payload.comboItems?.length) await db.comboItems.bulkPut(payload.comboItems);
      if (payload.stocks?.length) await db.stocks.bulkPut(payload.stocks);
      if (payload.stockMovements?.length) await db.stockMovements.bulkPut(payload.stockMovements);
      if (payload.customers?.length) await db.customers.bulkPut(payload.customers);
      if (payload.deliveryZones?.length) await db.deliveryZones.bulkPut(payload.deliveryZones);
      if (payload.orders?.length) await db.orders.bulkPut(payload.orders);
      if (payload.orderItems?.length) await db.orderItems.bulkPut(payload.orderItems);
      if (payload.payments?.length) await db.payments.bulkPut(payload.payments);
      if (payload.expenses?.length) await db.expenses.bulkPut(payload.expenses);
      if (payload.cashRegisters?.length) await db.cashRegisters.bulkPut(payload.cashRegisters);
      if (payload.cashMovements?.length) await db.cashMovements.bulkPut(payload.cashMovements);
      if (payload.auditLogs?.length) await db.auditLogs.bulkPut(payload.auditLogs);
    });
  } catch (err) {
    throw new Error(
      `Fallo al restaurar datos (${err instanceof Error ? err.message : 'error interno'}). Los datos activos anteriores permanecieron intactos.`
    );
  }

  return { restoredManifest: manifest, safetyBackupBlob: safety.blob };
}
