import { describe, expect, it } from 'vitest';
import { getChainBranchCapHint, getMarketLogo, getStoreTheme } from './marketUtils';
import type { Market } from '@/types';

const BASE_LOGO_URL = 'https://marketfiyati.org.tr/assets/images/marketim/logos';

describe('getMarketLogo', () => {
  it('resolves direct API chain slugs to upstream SVG logo URLs', () => {
    for (const slug of ['migros', 'bim', 'a101', 'sok', 'carrefour', 'tarim_kredi', 'hakmar']) {
      expect(getMarketLogo(slug)).toBe(`${BASE_LOGO_URL}/${slug}.svg`);
    }
  });

  it('normalizes Turkish display names, spaced variants, and branch strings', () => {
    expect(getMarketLogo('BİM')).toBe(`${BASE_LOGO_URL}/bim.svg`);
    expect(getMarketLogo('ŞOK Market')).toBe(`${BASE_LOGO_URL}/sok.svg`);
    expect(getMarketLogo('CarrefourSA')).toBe(`${BASE_LOGO_URL}/carrefour.svg`);
    expect(getMarketLogo('Tarım Kredi Kooperatif')).toBe(`${BASE_LOGO_URL}/tarim_kredi.svg`);
    expect(getMarketLogo('Migros - Kadıköy Şubesi')).toBe(`${BASE_LOGO_URL}/migros.svg`);
    expect(getMarketLogo('A 101')).toBe(`${BASE_LOGO_URL}/a101.svg`);
    expect(getMarketLogo('Hakmar Ekspres')).toBe(`${BASE_LOGO_URL}/hakmar.svg`);
  });

  it('returns null for file, other, empty inputs, and unknown multi-word store names', () => {
    expect(getMarketLogo('file')).toBeNull();
    expect(getMarketLogo('FİLE')).toBeNull();
    expect(getMarketLogo('other')).toBeNull();
    expect(getMarketLogo('')).toBeNull();
    expect(getMarketLogo('   ')).toBeNull();
    expect(getMarketLogo(null)).toBeNull();
    expect(getMarketLogo(undefined)).toBeNull();
    expect(getMarketLogo('Yerel Mahalle Bakkalı')).toBeNull();
  });
});

describe('getStoreTheme', () => {
  it('returns İpek Küllü Arduvaz theme metadata for known and fallback brands', () => {
    expect(getStoreTheme('BİM').label).toBe('BİM');
    expect(getStoreTheme('FİLE').label).toBe('FİLE');
    const custom = getStoreTheme('Yerel Market');
    expect(custom.label).toBe('Yerel Market');
    expect(custom.shortCode).toBe('YM');
  });
});

describe('getChainBranchCapHint', () => {
  const makeMarket = (id: string, brand: string, distance: number): Market => ({
    id,
    name: `${brand} Şube ${id}`,
    brand,
    address: 'Kadıköy',
    distance,
    latitude: 41,
    longitude: 29,
  });

  it('returns farthestKm when a chain hits 10 branches and stays noticeably inside requested radius', () => {
    const markets = Array.from({ length: 10 }, (_, idx) => makeMarket(`m-${idx}`, 'Migros', 0.4 + idx * 0.5));
    expect(getChainBranchCapHint(markets, 10)).toEqual({ farthestKm: 4.9 });
  });

  it('returns null when requested distance is small, no chain hits 10 branches, or farthest reaches radius', () => {
    const tenMarkets = Array.from({ length: 10 }, (_, idx) => makeMarket(`m-${idx}`, 'Migros', 0.4 + idx * 0.5));
    expect(getChainBranchCapHint(tenMarkets, 3)).toBeNull();

    const nineMarkets = tenMarkets.slice(0, 9);
    expect(getChainBranchCapHint(nineMarkets, 10)).toBeNull();

    const nearEdge = tenMarkets.map((m, idx) => (idx === 9 ? { ...m, distance: 9.7 } : m));
    expect(getChainBranchCapHint(nearEdge, 10)).toBeNull();
  });
});
