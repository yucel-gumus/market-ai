import { useEffect, useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { SEARCH } from '@/constants';
import { ProductService, mergeProductPages, nextProductPage } from '@/services/productService';
import type { SearchSettings } from '@/types';

export type ProductSortOrder = 'relevance' | 'lowest_price' | 'offer_unit_price';

interface Props {
  query: string;
  searchSettings: SearchSettings | null;
  enabled?: boolean;
  onlyDiscounted?: boolean;
  sortOrder?: ProductSortOrder;
}

export const useProductSearch = ({
  query,
  searchSettings,
  enabled = true,
  onlyDiscounted = false,
  sortOrder = 'relevance',
}: Props) => {
  const active = Boolean(enabled && searchSettings && query.trim().length >= SEARCH.MIN_QUERY_LENGTH);
  const result = useInfiniteQuery({
    queryKey: ['products', query.trim(), searchSettings?.depots, searchSettings?.latitude, searchSettings?.longitude, searchSettings?.distance, onlyDiscounted, sortOrder],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => ProductService.searchProducts({
      keywords: query.trim(), latitude: searchSettings!.latitude, longitude: searchSettings!.longitude,
      distance: searchSettings!.distance, depots: searchSettings!.depots, pages: pageParam, size: SEARCH.LIVE_PAGE_SIZE,
      ...(onlyDiscounted ? { offer_discount: ['true'] } : {}),
      ...(sortOrder !== 'relevance' ? { order: { name: sortOrder, type: 'asc' as const } } : {}),
    }, '/search-products', signal),
    getNextPageParam: (_last, pages) => {
      // Expose inconsistent/repeating pagination as a recoverable visible error below.
      try { return nextProductPage(pages); } catch { return undefined; }
    },
    enabled: active, staleTime: 60_000, gcTime: 120_000, retry: false, refetchOnWindowFocus: false,
  });
  const pages = result.data?.pages;
  const products = useMemo(() => mergeProductPages(pages ?? []), [pages]);
  let paginationError: Error | null = null;
  try { if (pages) nextProductPage(pages); } catch (error) { paginationError = error as Error; }
  const loadedPages = pages?.length ?? 0;
  const isApproximateMatch = pages?.[0]?.searchResultType === 3;
  const { hasNextPage, isFetching, isError, fetchNextPage } = result;
  const canAutoLoad = active && hasNextPage && !isFetching && !isError && !paginationError && loadedPages < SEARCH.AUTO_LOAD_MAX_PAGES;
  const hasMoreToLoad = Boolean(active && hasNextPage && !paginationError && loadedPages >= SEARCH.AUTO_LOAD_MAX_PAGES);
  useEffect(() => {
    if (canAutoLoad) void fetchNextPage();
  }, [canAutoLoad, fetchNextPage]);
  const totalResults = pages?.reduce((max, page) => Math.max(max, page.numberOfFound ?? 0), products.length) ?? 0;
  return { ...result, data: products, totalResults, loadedResults: products.length,
    isComplete: active && result.isSuccess && !result.isFetching && !result.hasNextPage && !paginationError,
    isApproximateMatch,
    hasMoreToLoad,
    loadMore: () => result.fetchNextPage(),
    error: paginationError ?? result.error,
    retrySearch: () => result.isFetchNextPageError ? result.fetchNextPage() : result.refetch(),
  };
};
