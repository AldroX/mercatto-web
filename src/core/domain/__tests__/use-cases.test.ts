import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { ComerciaDatabase, initializeDatabaseDefaults } from '../../database/db';
import { CommercialUseCases } from '../use-cases';

describe('Persistencia e Integridad Transaccional (Dexie + UseCases)', () => {
  let db: ComerciaDatabase;
  let useCases: CommercialUseCases;

  beforeEach(async () => {
    db = new ComerciaDatabase(`test_db_${crypto.randomUUID()}`);
    await db.open();
    await initializeDatabaseDefaults(db);
    useCases = new CommercialUseCases(db);
  });

  it('mantiene trazabilidad estricta de inventario y congela precios históricos en pedidos confirmados', async () => {
    const categories = await useCases.listCategories();
    const product = await useCases.saveProduct({
      name: 'Café Molido 500g',
      categoryId: categories[0].id,
      unit: 'unit',
      isBasicProduct: true,
      costStrategy: 'latest',
      manualCostUsd: '4',
      targetProfitPct: '25',
      isManualPrice: false,
      minStock: '5',
      initialStock: '2',
    });

    // Precio auto: 4 * 1.25 = 5 USD * 320 = 1600 CUP
    expect(product.priceUsd).toBe('5');
    expect(product.priceCup).toBe('1600');

    // Registrar compra confirmada de 10 unidades a 4.40 USD cada una
    const supplier = await useCases.saveSupplier({ name: 'Distribuidora Central' });
    await useCases.createAndConfirmPurchase({
      supplierId: supplier.id,
      currency: 'USD',
      extraExpenses: '0',
      deductFromCash: false,
      purchasedAt: new Date().toISOString(),
      confirmImmediately: true,
      items: [
        {
          productId: product.id,
          presentation: 'unit',
          quantity: '10',
          unitsPerPackage: '1',
          itemUnit: 'unit',
          netContentPerItem: '1',
          totalPrice: '44',
        },
      ],
    });

    // Stock debe ser 2 + 10 = 12
    const stocks = await useCases.listStocks();
    expect(stocks[0].quantityOnHand).toBe('12');

    // Verificar integridad contra ledger
    const integrity = await useCases.verifyStockIntegrity(product.id);
    expect(integrity.consistent).toBe(true);
    expect(integrity.ledgerSum).toBe('12');

    // Nuevo precio automático con último costo 4.40 -> 4.40 * 1.25 = 5.50 USD = 1760 CUP
    const refreshedProducts = await useCases.listProducts();
    expect(refreshedProducts[0].priceUsd).toBe('5.5');
    expect(refreshedProducts[0].priceCup).toBe('1760');

    // Crear cliente y pedido confirmado de 3 unidades
    const customer = await useCases.saveCustomer({ name: 'Ana García' });
    const order = await useCases.createOrder({
      customerId: customer.id,
      currency: 'CUP',
      discountCup: '0',
      status: 'confirmed',
      items: [{ itemType: 'product', productId: product.id, quantity: '3' }],
    });

    expect(order.totalCup).toBe('5280'); // 3 * 1760

    // Cambiar tasa USD/CUP a 400 — el pedido confirmado NO debe cambiar su total ni costo histórico
    await useCases.addExchangeRate({
      currency: 'USD',
      rateToCup: '400',
      effectiveAt: new Date(Date.now() + 1000).toISOString(),
      recalculateAutoPrices: true,
    });

    const ordersAfterRate = await useCases.listOrders();
    expect(ordersAfterRate.orders[0].totalCup).toBe('5280');
    expect(ordersAfterRate.orders[0].historicalCostCupSnapshot).toBe('4224'); // 3 * (4.4 * 320)

    // Registrar pago parcial en USD y verificar caja
    await useCases.registerOrderPayment({
      orderId: order.id,
      currency: 'USD',
      amount: '5',
      method: 'Transferencia',
    });

    const finance = await useCases.listFinanceData();
    const usdReg = finance.registers.find((r) => r.currency === 'USD');
    expect(usdReg?.balance).toBe('5');

    // Stock actual debe ser 12 - 3 = 9
    const integrityAfterOrder = await useCases.verifyStockIntegrity(product.id);
    expect(integrityAfterOrder.consistent).toBe(true);
    expect(integrityAfterOrder.materialized).toBe('9');
  });
});
