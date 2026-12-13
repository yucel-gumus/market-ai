'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { Store, Map, List, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/inline-alert';
import { DEFAULTS } from '@/constants';
import { useMarketFiltering } from '@/features/markets/hooks/useMarketFiltering';
import { sessionMatchesSelection } from '@/lib/locationSession';
import { getChainBranchCapHint, marketKey } from '@/lib/marketUtils';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/store/useAppStore';
import { Market, ParsedAddress } from '@/types';
import { MarketFilter } from './MarketFilter';
import { MarketCard } from './MarketCard';
import { LoadingState, ErrorState, EmptyState } from './MarketListStates';

const MarketMap = dynamic(() => import('@/components/MarketMap'), {
  ssr: false,
  loading: () => (
    <div
      className="flex items-center justify-center bg-[#EDF3EE] border border-[#BCC7D2] rounded-2xl"
      style={{ height: '400px', width: '100%' }}
      role="status"
      aria-label="Harita yükleniyor"
    >
      <div className="text-center text-sm font-semibold text-[#3E5164]">Harita yükleniyor...</div>
    </div>
  ),
});

interface MarketListProps {
  markets: Market[];
  distance?: number;
  selectedAddress?: ParsedAddress | null;
  /** Kayıtlı oturumdaki seçili şubeler; anasayfaya dönüldüğünde seçim bununla kurulur. */
  preselectedMarketKeys?: string[] | null;
  isLoading?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  className?: string;
}

export function MarketList({
  markets,
  distance = DEFAULTS.DISTANCE_KM,
  selectedAddress = null,
  preselectedMarketKeys = null,
  isLoading = false,
  error = null,
  onRetry,
  className,
}: MarketListProps) {
  const router = useRouter();
  const saveMarketSelection = useAppStore((s) => s.saveMarketSelection);
  const setMarketSession = useAppStore((s) => s.setMarketSession);
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [saveError, setSaveError] = useState<string | null>(null);

  const {
    markets: filteredMarkets,
    visibleMarkets,
    isInitialized,
    uniqueBrands,
    selectedBrands,
    hiddenMarkets,
    toggleBrand,
    toggleMarket,
    visibleCount,
  } = useMarketFiltering(markets, preselectedMarketKeys);

  // Marketler yüklenip seçildiğinde oturum hemen güncellenir: Navbar'daki rozet
  // ve üst menü bağlantıları CTA'ya basılmadan önce de güncel kalır.
  useEffect(() => {
    if (!isInitialized || isLoading || !selectedAddress || markets.length === 0) return;
    const current = useAppStore.getState().marketSession;
    if (visibleMarkets.length === 0) {
      if (current !== null) setMarketSession(null);
      return;
    }
    const nextKeys = visibleMarkets.map(marketKey).join('|');
    const sameSession =
      sessionMatchesSelection(current, selectedAddress, distance) &&
      current!.totalMarkets === markets.length &&
      current!.selectedMarkets.map(marketKey).join('|') === nextKeys;
    if (!sameSession) {
      saveMarketSelection({
        distance,
        selectedAddress,
        selectedMarkets: visibleMarkets,
        totalMarkets: markets.length,
      });
    }
  }, [isInitialized, isLoading, selectedAddress, distance, markets.length, visibleMarkets, saveMarketSelection, setMarketSession]);

  const handleMarkerClick = useCallback((market: Market) => {
    toggleMarket(market);
  }, [toggleMarket]);

  const getSelectedMarkets = (): Market[] =>
    filteredMarkets.filter((market) => !hiddenMarkets.has(marketKey(market)));
  const branchCapHint = getChainBranchCapHint(markets, distance);

  const handleSaveAndNavigate = (destination: '/ai-chat' | '/product-search') => {
    setSaveError(null);
    const selectedMarkets = getSelectedMarkets();

    if (selectedMarkets.length === 0) {
      setSaveError('Devam etmek için en az bir market seçin.');
      return;
    }

    try {
      saveMarketSelection({
        distance,
        selectedAddress,
        selectedMarkets,
        totalMarkets: markets.length,
      });
      router.push(destination);
    } catch {
      setSaveError('Veriler kaydedilirken bir hata oluştu.');
    }
  };

  if (isLoading) {
    return <LoadingState className={className} />;
  }

  if (error) {
    return <ErrorState error={error} onRetry={onRetry} className={className} />;
  }

  if (markets.length === 0) {
    return <EmptyState className={className} />;
  }

  return (
    <div className={cn('w-full space-y-4', className)}>
      <MarketFilter
        uniqueBrands={uniqueBrands}
        selectedBrands={selectedBrands}
        onToggleBrand={toggleBrand}
      />

      <div className="flex items-center justify-between bg-[#EDF3EE] p-3 rounded-2xl border border-[#BCC7D2] shadow-2xs">
        <div className="flex items-center gap-2 text-sm text-[#253341]">
          <Store className="h-5 w-5 text-[#AB421C] stroke-[2.5]" aria-hidden />
          <span className="font-bold">{markets.length} Market Bulundu</span>
          <span className="text-xs bg-[#DBE6DD] border border-[#BCC7D2] text-[#253341] font-bold px-2 py-0.5 rounded-lg ml-1">
            {visibleCount} seçili
          </span>
        </div>

        <div
          className="flex rounded-xl bg-[#F5F9F5] p-1 border border-[#BCC7D2]"
          role="group"
          aria-label="Görünüm modu"
        >
          <button
            type="button"
            onClick={() => setViewMode('list')}
            aria-pressed={viewMode === 'list'}
            className={cn(
              'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all cursor-pointer',
              viewMode === 'list'
                ? 'bg-[#EC7D55] text-[#253341] shadow-xs'
                : 'text-[#3E5164] hover:bg-[#DBE6DD] hover:text-[#253341]'
            )}
          >
            <List className="h-4 w-4" />
            Liste
          </button>
          <button
            type="button"
            onClick={() => setViewMode('map')}
            aria-pressed={viewMode === 'map'}
            className={cn(
              'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all cursor-pointer',
              viewMode === 'map'
                ? 'bg-[#EC7D55] text-[#253341] shadow-xs'
                : 'text-[#3E5164] hover:bg-[#DBE6DD] hover:text-[#253341]'
            )}
          >
            <Map className="h-4 w-4" />
            Harita
          </button>
        </div>
      </div>

      {branchCapHint && (
        <p className="text-xs text-[#3E5164] px-1">
          Bu bölgede servis her zincirden en fazla 10 şube döndürür (en uzak şube: {branchCapHint.farthestKm.toFixed(2).replace('.', ',')} km).
        </p>
      )}

      {saveError && (
        <InlineAlert
          message={saveError}
          className="mb-3"
          onDismiss={() => setSaveError(null)}
        />
      )}

      {visibleCount > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Button
            type="button"
            onClick={() => handleSaveAndNavigate('/ai-chat')}
            className="bg-[#EC7D55] text-[#253341] hover:bg-[#AB421C] hover:text-[#F5F9F5] font-bold h-12 rounded-2xl shadow-sm text-sm"
          >
            <span>Kensai ile Devam Et ({visibleCount} Market)</span>
            <ArrowRight className="h-4 w-4 ml-1" />
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => handleSaveAndNavigate('/product-search')}
            className="bg-[#3E5164] text-[#F5F9F5] hover:bg-[#253341] font-bold h-12 rounded-2xl shadow-2xs text-sm"
          >
            <span>Ürün Aramaya Git ({visibleCount} Market)</span>
            <ArrowRight className="h-4 w-4 ml-1" />
          </Button>
        </div>
      ) : (
        <InlineAlert
          variant="warning"
          message="Devam etmek için en az bir market seçmelisiniz."
          role="status"
        />
      )}

      {viewMode === 'map' ? (
        <div className="space-y-3">
          <MarketMap
            userLocation={selectedAddress}
            markets={filteredMarkets}
            hiddenMarkets={hiddenMarkets}
            onMarkerClick={handleMarkerClick}
          />
          <p className="text-center text-xs font-semibold text-[#3E5164]">
            Haritada marker ikonlarına tıklayarak marketleri seçebilir veya filtreleyebilirsiniz
          </p>
        </div>
      ) : (
        <div className="max-h-[32rem] space-y-3 overflow-y-auto pr-2 pb-3">
          {filteredMarkets.map((market, index) => {
            const isVisible = !hiddenMarkets.has(marketKey(market));

            return (
              <MarketCard
                key={`${market.id}-${index}`}
                market={market}
                isVisible={isVisible}
                onToggleMarket={toggleMarket}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
