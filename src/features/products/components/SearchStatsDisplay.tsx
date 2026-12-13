'use client';

import { Button } from '@/components/ui/button';
import { SEARCH } from '@/constants';
import { SearchStats } from '@/types';
import { BarChart3 } from 'lucide-react';

interface SearchStatsDisplayProps {
  stats: SearchStats;
  query: string;
  isLoading?: boolean;
  error?: string | null;
  onLoadMore?: () => void;
}

export function SearchStatsDisplay({
  stats,
  query,
  isLoading = false,
  error,
  onLoadMore,
}: SearchStatsDisplayProps) {
  if (query.trim().length < SEARCH.MIN_QUERY_LENGTH || isLoading) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 mt-3 p-2.5 bg-[#EDF3EE] border border-[#BCC7D2] rounded-xl">
      <div className="flex items-center gap-2 text-xs font-bold text-[#3E5164]">
        <BarChart3 className="h-4 w-4 text-[#AB421C]" />
        <span>
          <span className="text-[#253341] bg-[#DBE6DD] border border-[#BCC7D2] px-1.5 py-0.5 rounded-md">
            {stats.loadedResults ?? stats.totalResults}
          </span>{' '}
          / {stats.totalResults} ürün{' '}
          {error
            ? '· Arama eksik, yeniden deneyin'
            : stats.complete
              ? '· Tüm sonuçlar yüklendi'
              : stats.loadingMore
                ? '· Diğer sonuçlar yükleniyor…'
                : stats.hasMore
                  ? '· Daha fazla sonuç mevcut'
                  : '· Arama henüz tamamlanmadı'}
        </span>
      </div>
      {!error && !stats.complete && !stats.loadingMore && stats.hasMore && onLoadMore && (
        <Button type="button" size="sm" variant="outline" onClick={onLoadMore} className="h-7 text-xs">
          Daha fazla ürün yükle
        </Button>
      )}
      {stats.approximateMatch && stats.totalResults > 0 && (
        <p className="w-full text-xs font-medium text-[#AB421C]">
          Tam eşleşme bulunamadı; yaklaşık sonuçlar gösteriliyor.
        </p>
      )}
    </div>
  );
}
