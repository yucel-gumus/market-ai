import { describe, expect, it } from 'vitest';
import { formatBranchList, planCartChanges, projectPlanForCart, type LivePlanPick } from '@/lib/applyConsolidation';
import type { ConsolidationPlan, Product } from '@/types';

const product = (id: string, title: string): Product => ({ id, title, productDepotInfoList: [] });

const plan = (items: { ingredient: string; product: Product; depotId: string }[]): ConsolidationPlan => ({
  branches: [{ depotId: 'd-1', marketAdi: 'bim' }], total: 100, delta: 5,
  items: items.map(item => ({ ...item, price: 10 })),
  switches: [],
});

describe('planCartChanges', () => {
  it('aynı ürün başka şubedeyse yalnızca şubeyi sabitler', () => {
    const p = product('p-1', 'Soğan 1 Kg');
    const changes = planCartChanges(plan([{ ingredient: 'kuru soğan', product: p, depotId: 'd-9' }]),
      [{ ingredient: 'kuru soğan', product: p, quantity: 2 }]);
    expect(changes.depotUpdates).toEqual([{ productId: 'p-1', depotId: 'd-9' }]);
    expect(changes.adds).toEqual([]);
    expect(changes.removes).toEqual([]);
  });

  it('farklı ürün seçildiyse eskiyi çıkarır, yenisini adetle ekler ve değişimi bildirir', () => {
    const changes = planCartChanges(plan([{ ingredient: 'tavuk göğsü', product: product('p-2', 'Piliç Göğüs'), depotId: 'd-3' }]),
      [{ ingredient: 'tavuk göğsü', product: product('p-1', 'Tavuk But'), quantity: 3 }]);
    expect(changes.removes).toEqual(['p-1']);
    expect(changes.adds).toEqual([{ product: expect.objectContaining({ id: 'p-2' }), depotId: 'd-3', quantity: 3 }]);
    expect(changes.switches).toEqual([{ ingredient: 'tavuk göğsü', fromTitle: 'Tavuk But', toTitle: 'Piliç Göğüs' }]);
  });

  it('sepette adet yoksa 1 kabul eder', () => {
    const changes = planCartChanges(plan([{ ingredient: 'tuz', product: product('p-5', 'Tuz'), depotId: 'd-1' }]), [{ ingredient: 'tuz' }]);
    expect(changes.adds[0].quantity).toBe(1);
    expect(changes.removes).toEqual([]);
  });

  it('sepette karşılığı olmayan plan kalemini atlar', () => {
    const changes = planCartChanges(plan([{ ingredient: 'yok', product: product('p-9', 'Yok'), depotId: 'd-1' }]), []);
    expect(changes).toEqual({ removes: [], adds: [], depotUpdates: [], switches: [], productIds: [] });
  });

  it('plan kapsamındaki ürün kimliklerini döndürür', () => {
    const changes = planCartChanges(plan([
      { ingredient: 'a', product: product('p-1', 'A'), depotId: 'd-1' },
      { ingredient: 'b', product: product('p-2', 'B'), depotId: 'd-1' },
    ]), [{ ingredient: 'a', product: product('p-1', 'A') }, { ingredient: 'b', product: product('p-7', 'B eski') }]);
    expect(changes.productIds).toEqual(['p-1', 'p-2']);
    expect(changes.removes).toEqual(['p-7']);
  });
  it('malzemeyi normalize ederek eşleştirir (büyük/küçük harf, boşluk)', () => {
    const changes = planCartChanges(plan([{ ingredient: ' Kuru Soğan ', product: product('p-2', 'Soğan'), depotId: 'd-1' }]),
      [{ ingredient: 'kuru soğan', product: product('p-1', 'Eski Soğan') }]);
    expect(changes.removes).toEqual(['p-1']);
    expect(changes.productIds).toEqual(['p-2']);
  });

  it('ürün değişince adedi yeni paketin boyutuna göre yeniden hesaplar', () => {
    const changes = planCartChanges(plan([{ ingredient: 'un', product: product('p-2', 'Un 500 g'), depotId: 'd-1' }]),
      [{ ingredient: 'un', product: product('p-1', 'Un 1 Kg'), quantity: 1, quantityFor: () => 2 }]);
    expect(changes.adds[0].quantity).toBe(2);
  });

  it('yeni paket için adet hesaplanamıyorsa mevcut adedi korur', () => {
    const changes = planCartChanges(plan([{ ingredient: 'un', product: product('p-2', 'Un'), depotId: 'd-1' }]),
      [{ ingredient: 'un', product: product('p-1', 'Un 1 Kg'), quantity: 3, quantityFor: () => undefined }]);
    expect(changes.adds[0].quantity).toBe(3);
  });
});

describe('projectPlanForCart', () => {
  it('çıkarılan malzemeleri plan önizlemesinden düşer ve kalan switch toplamını kullanır', () => {
    const basePlan: ConsolidationPlan = {
      branches: [{ depotId: 'd-1', marketAdi: 'a101' }],
      total: 500,
      delta: 461.05,
      items: [
        { ingredient: 'domates', product: product('p-1', 'Domates'), depotId: 'd-1', price: 30, quantity: 2 },
        { ingredient: 'karabiber', product: product('p-2', 'Karabiber'), depotId: 'd-1', price: 20, quantity: 1 },
      ],
      switches: [
        { ingredient: 'domates', fromTitle: 'Eski Domates', toTitle: 'Domates', delta: 10 },
        { ingredient: 'karabiber', fromTitle: 'Destan Karabiber', toTitle: 'Diyar Karabiber', delta: 7.5 },
      ],
    };

    const projected = projectPlanForCart(basePlan, [' Karabiber ']);
    expect(projected.items.map(i => i.ingredient)).toEqual(['domates']);
    expect(projected.switches.map(s => s.ingredient)).toEqual(['domates']);
    expect(projected.displayTotal).toBe(480);
    expect(projected.displayDelta).toBe(10);
    expect(projected.deltaIsEstimate).toBe(true);
    expect(projected.hasSameProductDepotDiff).toBe(false);
  });

  it('çıkarılan yoksa sunucu delta değerini korur ve aynı-ürün şube farkını işaretler', () => {
    const basePlan: ConsolidationPlan = {
      branches: [{ depotId: 'd-1', marketAdi: 'bim' }],
      total: 200,
      delta: 12.5,
      items: [{ ingredient: 'yağ', product: product('p-1', 'Yağ'), depotId: 'd-1', price: 100 }],
      switches: [{ ingredient: 'yumurta', fromTitle: 'A', toTitle: 'B', delta: 12.0 }],
    };

    const projected = projectPlanForCart(basePlan, []);
    expect(projected.displayDelta).toBe(12.5);
    expect(projected.deltaIsEstimate).toBe(false);
    expect(projected.hasSameProductDepotDiff).toBe(true);
  });

  it('plan şube adlarını ham anahtar yerine okunur marka etiketiyle birleştirir', () => {
    expect(formatBranchList([{ depotId: 'd-1', marketAdi: 'a101' }])).toBe('A101');
    expect(formatBranchList([
      { depotId: 'd-1', marketAdi: 'bim' },
      { depotId: 'd-2', marketAdi: 'carrefour' },
    ])).toBe('BİM + CarrefourSA');
  });

  it('canlı sepet seçimi verildiğinde kardeş planın farkını ve değişimlerini mevcut sepete göre hesaplar', () => {
    const targetPlan: ConsolidationPlan = {
      branches: [{ depotId: 'd-single', marketAdi: 'bim' }],
      total: 100,
      delta: -20, // Eski başlangıç sepeti (₺120) için hesaplanmıştı.
      items: [
        { ingredient: 'domates', product: product('p-dom-bim', 'BİM Domates'), depotId: 'd-single', price: 40, quantity: 1 },
        { ingredient: 'makarna', product: product('p-mak-ortak', 'Filiz Makarna'), depotId: 'd-single', price: 30, quantity: 2 },
      ],
      switches: [
        { ingredient: 'makarna', fromTitle: 'İlk Seçim Makarna', toTitle: 'Filiz Makarna', delta: -10 },
      ],
    };
    const livePicks: LivePlanPick[] = [
      { ingredient: 'domates', productId: 'p-dom-a101', title: 'A101 Domates', unitPrice: 35, quantity: 1 },
      { ingredient: 'makarna', productId: 'p-mak-ortak', title: 'Filiz Makarna', unitPrice: 30, quantity: 2 },
    ];

    const projected = projectPlanForCart(targetPlan, [], livePicks);
    // Plan toplamı: 40*1 + 30*2 = 100; Mevcut toplam: 35*1 + 30*2 = 95 => fark +5
    expect(projected.displayTotal).toBe(100);
    expect(projected.displayDelta).toBe(5);
    expect(projected.deltaIsEstimate).toBe(false);
    expect(projected.hasSameProductDepotDiff).toBe(false);
    expect(projected.switches).toEqual([
      { ingredient: 'domates', fromTitle: 'A101 Domates', toTitle: 'BİM Domates', delta: 5 },
    ]);
  });

  it('aynı ürün farklı şubede farklı fiyattaysa şube farkını displayDelta ve hasSameProductDepotDiff ile yansıtır', () => {
    const targetPlan: ConsolidationPlan = {
      branches: [{ depotId: 'd-bim', marketAdi: 'bim' }],
      total: 55,
      delta: 0,
      items: [
        { ingredient: 'yağ', product: product('p-yag', 'Ayçiçek Yağı'), depotId: 'd-bim', price: 55, quantity: 1 },
      ],
      switches: [],
    };
    const livePicks: LivePlanPick[] = [
      { ingredient: 'yağ', productId: 'p-yag', title: 'Ayçiçek Yağı', unitPrice: 50, quantity: 1 },
    ];

    const projected = projectPlanForCart(targetPlan, [], livePicks);
    expect(projected.switches).toEqual([]);
    expect(projected.displayTotal).toBe(55);
    expect(projected.displayDelta).toBe(5);
    expect(projected.hasSameProductDepotDiff).toBe(true);
  });

  it('canlı projeksiyonda farklı ürüne geçerken paket adedini quantityFor ile yeniden hesaplar', () => {
    const smallFlour = product('p-un-500', 'Un 500 Gr');
    const targetPlan: ConsolidationPlan = {
      branches: [{ depotId: 'd-bim', marketAdi: 'bim' }],
      total: 30,
      delta: 0,
      items: [
        { ingredient: 'un', product: smallFlour, depotId: 'd-bim', price: 30, quantity: 1 },
      ],
      switches: [],
    };
    const livePicks: LivePlanPick[] = [
      {
        ingredient: 'un',
        productId: 'p-un-1000',
        title: 'Un 1 Kg',
        unitPrice: 52,
        quantity: 1,
        quantityFor: p => (p.id === 'p-un-500' ? 2 : 1),
      },
    ];

    const projected = projectPlanForCart(targetPlan, [], livePicks);
    expect(projected.displayTotal).toBe(60); // 30 * 2 paket
    expect(projected.displayDelta).toBe(8);  // 60 - 52
    expect(projected.switches[0]?.delta).toBe(8);
  });

  it('canlı seçimlerden biri fiyatsızsa NaN üretmeden plan bazına güvenli geri döner', () => {
    const basePlan: ConsolidationPlan = {
      branches: [{ depotId: 'd-1', marketAdi: 'bim' }],
      total: 120,
      delta: -15,
      items: [
        { ingredient: 'süt', product: product('p-1', 'Süt'), depotId: 'd-1', price: 45, quantity: 1 },
      ],
      switches: [
        { ingredient: 'süt', fromTitle: 'Eski Süt', toTitle: 'Süt', delta: -15 },
      ],
    };
    const livePicks: LivePlanPick[] = [
      { ingredient: 'süt', productId: 'p-x', title: 'Süt X', unitPrice: undefined, quantity: 1 },
    ];

    const projected = projectPlanForCart(basePlan, [], livePicks);
    expect(Number.isNaN(projected.displayTotal)).toBe(false);
    expect(Number.isNaN(projected.displayDelta)).toBe(false);
    expect(projected.displayTotal).toBe(120);
    expect(projected.displayDelta).toBe(-15);
  });
});
