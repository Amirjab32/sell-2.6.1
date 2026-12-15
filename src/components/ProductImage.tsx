import { Cpu } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DEFAULT_PRODUCT_PLACEHOLDER_SVG, getProductImageUrl } from '../lib/image';

interface ProductImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  eager?: boolean;
  blendMode?: 'auto' | 'none';
}

export function ProductImage({
  src,
  alt,
  className = '',
  eager = false,
  blendMode = 'auto',
}: ProductImageProps) {
  const resolved = getProductImageUrl(src);
  const safeAlt = alt?.trim() || 'تصویر محصول اگزو تک';
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [resolved]);

  if (hasError) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 bg-[var(--exo-surface-2)] text-[var(--exo-text-muted)] p-4 rounded-lg ${className}`}
        role="img"
        aria-label={safeAlt}
      >
        <Cpu className="w-9 h-9 text-[var(--exo-accent)] opacity-70" aria-hidden="true" />
        <span className="text-xs text-[var(--exo-text-muted)] text-center line-clamp-2 max-w-[180px]">
          {safeAlt}
        </span>
      </div>
    );
  }

  const blendClass = blendMode === 'auto' ? 'mix-blend-multiply dark:mix-blend-normal' : '';

  return (
    <img
      src={resolved}
      alt={safeAlt}
      referrerPolicy="no-referrer"
      loading={eager ? 'eager' : 'lazy'}
      onError={(e) => {
        const img = e.currentTarget;
        if (img.src !== DEFAULT_PRODUCT_PLACEHOLDER_SVG) {
          img.src = DEFAULT_PRODUCT_PLACEHOLDER_SVG;
        } else {
          setHasError(true);
        }
      }}
      className={`${blendClass} ${className}`.trim()}
    />
  );
}
