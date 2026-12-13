import { describe, expect, it } from 'vitest';
import { buildIngredientMatches, toProduct } from './ingredientSelection';
import type { SelectProductsProduct, SelectProductsSelection } from '@/services/llmService';

const product = (id: string, title: string, price = 10): SelectProductsProduct => ({
  id, title, price, productDepotInfoList: [{ depotId: 'a', depotName: 'A', marketAdi: 'A', price, unitPrice: '10' }],
});
const answer = (
  ingredient: string,
  raw: SelectProductsProduct | null,
  overrides: Partial<SelectProductsSelection> = {},
  alternatives: SelectProductsProduct[] = []
): SelectProductsSelection => ({
  success: true, searchedIngredient: ingredient, matchType: 'direct', reasoning: 'Uygun ürün',
  product: raw, alternatives, ...overrides,
});

describe('toProduct', () => {
  it('rejects missing identity and products without a valid depot price', () => {
    expect(toProduct({ title: 'Domates' })).toBeNull();
    expect(toProduct({ id: 'x', title: 'Domates', productDepotInfoList: [] })).toBeNull();
    expect(toProduct({ id: 'x', title: 'Domates', productDepotInfoList: [{ depotId: 'a', depotName: 'A', marketAdi: 'A', price: 0, unitPrice: '0' }] })).toBeNull();
  });
  it('drops invalid depot prices but keeps the product', () => {
    const result = toProduct({
      id: 'x', title: 'Domates',
      productDepotInfoList: [
        { depotId: 'a', depotName: 'A', marketAdi: 'A', price: 12, unitPrice: '12' },
        { depotId: 'b', depotName: 'B', marketAdi: 'B', price: Number.NaN, unitPrice: '-' },
      ],
    });
    expect(result?.productDepotInfoList.map(d => d.depotId)).toEqual(['a']);
  });
});

describe('buildIngredientMatches (sunucu-taraflı seçim)', () => {
  it('takes the server selection directly, without re-matching by title', () => {
    const matches = buildIngredientMatches(['domates'], [
      answer('domates', product('t2', 'Domates 500 g'), {}, [product('t1', 'Domates 1 kg'), product('t2', 'Domates 500 g')]),
    ]);
    // Başlık birebir eşleşmese de sunucunun doğruladığı kimlik seçilir.
    expect(matches[0].product?.id).toBe('t2');
    expect(matches[0].source).toBe('ai');
    expect(matches[0].candidates.map(c => c.id)).toEqual(['t1', 't2']);
  });
  it('never auto-selects an unsafe answer (failed, alternative match, or identity-less)', () => {
    for (const selection of [
      answer('süt', product('s1', 'Süt 1 l'), { success: false }),
      answer('süt', product('s1', 'Süt 1 l'), { matchType: 'alternative' }),
      answer('süt', { title: 'Süt 1 l' } as SelectProductsProduct),
    ]) {
      expect(buildIngredientMatches(['süt'], [selection])[0].product).toBeUndefined();
    }
  });
  it('keeps unmatched ingredients visible with their alternatives', () => {
    const matches = buildIngredientMatches(['domates', 'süt', 'tuz'], [
      answer('domates', product('t1', 'Domates 1 kg')),
      answer('süt', null, { success: false }, [product('s1', 'Süt 1 l')]),
    ]);
    expect(matches.filter(m => !m.product).map(m => m.ingredient)).toEqual(['süt', 'tuz']);
    expect(matches[1].candidates.map(c => c.id)).toEqual(['s1']);
    expect(matches[2].candidates).toEqual([]);
  });
  it('always exposes the selected product among the candidates', () => {
    // Sunucu seçileni alternatif listesinde göndermezse bile kullanıcı onu görebilmeli.
    const matches = buildIngredientMatches(['süt'], [answer('süt', product('s1', 'Süt 1 l'), {}, [product('s2', 'Süt 2 l')])]);
    expect(matches[0].candidates.map(c => c.id)).toEqual(['s1', 's2']);
  });
  it('prevents assigning the same product id to multiple ingredients', () => {
    const matches = buildIngredientMatches(['kuvertür', 'bitter'], [
      answer('kuvertür', product('dup-1', 'Bitter Çikolata'), {}, [product('dup-1', 'Bitter Çikolata')]),
      answer('bitter', product('dup-1', 'Bitter Çikolata'), {}, [product('dup-1', 'Bitter Çikolata'), product('alt-2', 'Ülker Bitter')]),
    ]);
    expect(matches[0].product?.id).toBe('dup-1');
    expect(matches[1].product).toBeUndefined();
    expect(matches[1].candidates.map(c => c.id)).toEqual(['alt-2']);
  });
  it('stamps priceCheckedAt on matched products and candidates while preserving existing timestamps', () => {
    const existingTs = '2026-12-13T01:00:00.000Z';
    const checkedAt = '2026-12-13T03:00:00.000Z';
    const stampedProduct = { ...product('s1', 'Süt 1 l'), priceCheckedAt: existingTs };
    const unstampedAlt = product('s2', 'Süt 2 l');
    const matches = buildIngredientMatches(
      ['süt'],
      [answer('süt', stampedProduct, {}, [stampedProduct, unstampedAlt])],
      checkedAt
    );
    expect(matches[0].product?.priceCheckedAt).toBe(existingTs);
    expect(matches[0].candidates.find(c => c.id === 's1')?.priceCheckedAt).toBe(existingTs);
    expect(matches[0].candidates.find(c => c.id === 's2')?.priceCheckedAt).toBe(checkedAt);
  });
});
