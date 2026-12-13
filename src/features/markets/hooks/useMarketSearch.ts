import { useQuery } from '@tanstack/react-query';
import { MarketService } from '@/services/marketService';
import { Market, MarketSearchRequest } from '@/types';
import { isRetryableError, getErrorMessage } from '@/lib/errorUtils';

export const useMarketSearch = (request: MarketSearchRequest | null) => {
  return useQuery<Market[], Error>({
    queryKey: ['markets', request],
    queryFn: () => {
      if (!request) throw new Error('Search request is required');
      return MarketService.searchNearbyMarkets(request);
    },
    
    enabled: Boolean(
      request && 
      request.latitude && 
      request.longitude && 
      request.distance > 0
    ),
    
    staleTime: 10 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    
    // Yalnızca ağ/5xx hataları yeniden denenir; 400 doğrulama ve 429 hız sınırı kesin hatadır.
    retry: (failureCount, error) => isRetryableError(error) && failureCount < 3,
    
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000),
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
    meta: {
      errorMessage: (error: Error) => getErrorMessage(error)
    }
  });
};
