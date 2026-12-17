import React, { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { useServices } from '../../core/di/ServiceContext';

export const BlobImage: React.FC<{
  imageId?: string;
  alt: string;
  className?: string;
}> = ({ imageId, alt, className = 'w-11 h-11 rounded-lg' }) => {
  const { useCases } = useServices();
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let activeUrl: string | null = null;
    let cancelled = false;

    if (!imageId) {
      setUrl(null);
      return;
    }

    useCases.getImageBlobUrl(imageId).then((res) => {
      if (cancelled) {
        if (res) URL.revokeObjectURL(res);
        return;
      }
      activeUrl = res;
      setUrl(res);
    });

    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [imageId, useCases]);

  if (!url) {
    return (
      <div
        className={`${className} flex items-center justify-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 shrink-0`}
        aria-hidden="true"
      >
        <Package className="w-5 h-5" />
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={alt}
      referrerPolicy="no-referrer"
      className={`${className} object-cover border border-slate-200 dark:border-slate-700 shrink-0`}
    />
  );
};
