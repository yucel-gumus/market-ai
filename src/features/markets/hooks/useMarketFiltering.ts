'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Market } from '@/types';
import { detectMarketBrand, marketKey, type MarketBrand } from '@/lib/marketUtils';
import { brandsFromPreselectedMarkets, hiddenKeysForPreselection } from '@/lib/locationSession';

/**
 * @param preselectedKeys Kayıtlı oturumdaki seçili şubelerin anahtarları. Verilirse
 *   liste yüklendiğinde seçim bu hâle kurulur (kullanıcı anasayfaya döndüğünde
 *   seçiminin sıfırlanmaması, görünüp düzenlenebilmesi için).
 */
export function useMarketFiltering(markets: Market[], preselectedKeys?: string[] | null) {
  const [selectedBrands, setSelectedBrands] = useState<Set<MarketBrand>>(new Set());
  const [hiddenMarkets, setHiddenMarkets] = useState<Set<string>>(new Set());

  const uniqueBrands = useMemo(() => {
    const brands = new Set<MarketBrand>();
    markets.forEach(market => {
      brands.add(detectMarketBrand(market.brand || market.name));
    });
    return Array.from(brands);
  }, [markets]);

  // Marka satırı ve şube seçimi TEK imzayla kurulur: aynı market listesi için canlı store
  // senkronizasyonu sırasında yeniden çalışmaz; aksi halde sonsuz döngü oluşur.
  const marketSignature = useMemo(() => markets.map(marketKey).join('|'), [markets]);
  const appliedSeedRef = useRef<string | null>(null);
  const [seededSignature, setSeededSignature] = useState<string | null>(null);

  useEffect(() => {
    if (markets.length === 0) {
      appliedSeedRef.current = null;
      setSeededSignature(null);
      return;
    }
    if (appliedSeedRef.current === marketSignature) return;
    appliedSeedRef.current = marketSignature;

    const preselected = preselectedKeys ?? [];
    setHiddenMarkets(hiddenKeysForPreselection(markets, preselected, marketKey));
    const brands = brandsFromPreselectedMarkets(markets, preselected, marketKey, detectMarketBrand);
    setSelectedBrands(brands ?? new Set(uniqueBrands));
    setSeededSignature(marketSignature);
  }, [markets, marketSignature, preselectedKeys, uniqueBrands]);

  const filteredMarkets = useMemo(() => {
    return markets.filter(market => {
      const brand = detectMarketBrand(market.brand || market.name);
      return selectedBrands.has(brand);
    });
  }, [markets, selectedBrands]);

  const visibleMarkets = useMemo(() => {
    return filteredMarkets.filter(market => !hiddenMarkets.has(marketKey(market)));
  }, [filteredMarkets, hiddenMarkets]);

  const toggleBrand = (brand: MarketBrand) => {
    // Fonksiyonel güncelleme: ardışık tıklamalar aynı render'ın kopyasından hesaplanıp
    // birbirini ezmesin (marka kapatma/açma kaydı sessizce kaybolabiliyordu).
    const wasSelected = selectedBrands.has(brand);
    setSelectedBrands(prev => {
      const next = new Set(prev);
      if (next.has(brand)) {
        next.delete(brand);
      } else {
        next.add(brand);
      }
      return next;
    });

    // Marka yeniden açılıyorsa şubeleri listede geri gelsin (daha önce tek tek gizlenmiş olabilir).
    if (!wasSelected) {
      setHiddenMarkets(prev => {
        const next = new Set(prev);
        markets.forEach(market => {
          if (detectMarketBrand(market.brand || market.name) === brand) {
            next.delete(marketKey(market));
          }
        });
        return next;
      });
    }
  };

  const toggleMarket = useCallback((market: Market) => {
    const key = marketKey(market);
    setHiddenMarkets(prev => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  return {
    markets: filteredMarkets,
    visibleMarkets,
    isInitialized: markets.length > 0 && seededSignature === marketSignature,
    uniqueBrands,
    selectedBrands,
    hiddenMarkets,
    toggleBrand,
    toggleMarket,
    visibleCount: visibleMarkets.length,
  };
}
