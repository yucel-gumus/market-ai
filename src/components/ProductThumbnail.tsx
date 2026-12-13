'use client';

import { useState } from 'react';
import Image from 'next/image';
import { Package } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ProductThumbnailProps {
  src?: string;
  alt: string;
  className?: string;
  imageClassName?: string;
  iconClassName?: string;
}

/** Ürün görseli yüklenene kadar veya hata verdiğinde düzenli bir paket ikonu gösterir. */
export function ProductThumbnail({
  src,
  alt,
  className,
  imageClassName = 'object-contain p-1',
  iconClassName = 'h-7 w-7 text-[#3E5164]/50',
}: ProductThumbnailProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const hasValidSrc = Boolean(src && failedSrc !== src);
  const isLoaded = Boolean(src && loadedSrc === src);

  return (
    <div className={cn('relative shrink-0 bg-[#F5F9F5] border border-[#BCC7D2] overflow-hidden flex items-center justify-center shadow-2xs', className)}>
      {(!hasValidSrc || !isLoaded) && <Package className={iconClassName} aria-hidden />}
      {hasValidSrc && src && (
        <Image
          src={src}
          alt={alt}
          fill
          unoptimized
          onLoad={(event) => {
            if (event.currentTarget.naturalWidth === 0) {
              setFailedSrc(src);
            } else {
              setLoadedSrc(src);
            }
          }}
          onError={() => setFailedSrc(src)}
          className={cn(imageClassName, 'transition-opacity duration-150', isLoaded ? 'opacity-100' : 'opacity-0')}
        />
      )}
    </div>
  );
}
