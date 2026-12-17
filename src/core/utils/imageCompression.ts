export interface CompressedImageResult {
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
}

/**
 * Compresses an uploaded image file into a lightweight WebP/JPEG Blob
 * (max 960px on longest side) before storing in IndexedDB.
 */
export async function compressImageFile(
  file: File,
  maxDimension = 960,
  quality = 0.8
): Promise<CompressedImageResult> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('No se pudo inicializar el contexto gráfico para comprimir la imagen.');
  }

  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const tryMime = 'image/webp';
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else {
          canvas.toBlob(
            (fallback) => {
              if (fallback) resolve(fallback);
              else reject(new Error('No se pudo generar el Blob de la imagen.'));
            },
            'image/jpeg',
            quality
          );
        }
      },
      tryMime,
      quality
    );
  });

  return {
    blob,
    mimeType: blob.type || 'image/jpeg',
    sizeBytes: blob.size,
    width,
    height,
  };
}
