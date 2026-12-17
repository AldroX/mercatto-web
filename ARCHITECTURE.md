# Comercia — Arquitectura y Reglas Comerciales

## 1. Justificación Tecnológica
El proyecto base proporcionado opera sobre **Vite + React 19 + TypeScript + Tailwind CSS v4**. Siguiendo la regla de analizar el proyecto existente sin sobrescribir ni romper la infraestructura activa del entorno, se mantuvo React 19 + Vite como capa de presentación y empaquetado, aplicando estrictamente la arquitectura limpia solicitada:

- **Persistencia local**: `Dexie.js` sobre `IndexedDB` con índices, transacciones atómicas, compresión de imágenes a `Blob` (WebP/JPEG) y verificación de cuota (`navigator.storage.persist()` / `estimate()`).
- **Precisión monetaria**: `decimal.js` con precisión de 28 dígitos y persistencia como cadenas decimales normalizadas (cero aritmética flotante de JavaScript para dinero, tasas o rentabilidad).
- **Offline & PWA**: `vite-plugin-pwa` con precaché local de assets, fuentes empaquetadas localmente (`@fontsource/*`, sin CDNs), aviso de actualización sin interrumpir formularios y botón de instalación en app.
- **Reportes y respaldos**: `JSZip` (respaldo ZIP con `manifest.json`, `database.json`, `images/` y hashes SHA-256), `ExcelJS` y `jsPDF` funcionando 100% sin conexión.

## 2. Capas Arquitectónicas
- `src/core/business-engine/`: Motor comercial puro en TypeScript + `decimal.js`, sin dependencias de React ni Dexie.
- `src/core/database/`: Esquema Dexie, entidades tipadas, manejo de errores de almacenamiento y verificación de cuotas.
- `src/core/domain/`: `CommercialUseCases` que encapsula las transacciones entre módulos (compras -> inventario + historial; pedidos -> inventario + congelación de precios; pagos -> cajas).
- `src/core/di/`: `ServiceProvider` que inyecta dependencias hacia la UI; ningún componente accede directamente a IndexedDB.
- `src/features/` y `src/shared/`: Módulos funcionales independientes y primitivos UI compartidos.

## 3. Reglas Comerciales Clave
1. **Moneda base y resolución temporal de tasas**: El CUP es la moneda base. Para una fecha `T`, se aplica la tasa con mayor `effectiveAt <= T`.
2. **Regla inicial de precio en CUP**: `Precio en USD × (tasa USD/CUP + recargo configurado)`.
3. **Margen vs Markup**:
   - **Markup (% sobre costo)**: `(Precio - Costo) / Costo × 100`.
   - **Margen (% sobre venta)**: `(Precio - Costo) / Precio × 100`.
   Ambos indicadores se muestran explícitamente y se recalculan tras el redondeo comercial.
4. **Inmutabilidad histórica**: Los pedidos confirmados congelan tasas, costos históricos y precios unitarios en snapshots propios. Recalcular tasas solo actualiza precios automáticos y respeta precios manuales.
5. **Trazabilidad de inventario**: Toda variación de existencia registra obligatoriamente un `StockMovement` dentro de una transacción Dexie.

## 4. Limitaciones del Almacenamiento Local
- Los datos residen únicamente en el perfil y origen del navegador actual (sin nube ni sincronización automática).
- Si el usuario borra datos del sitio o cambia de navegador/dispositivo, debe exportar e importar un respaldo ZIP desde **Ajustes**.
