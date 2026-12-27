'use client';

import { useEffect, useState } from 'react';

export function useLocalImagePreview(file: File | undefined) {
  const [preview, setPreview] = useState<{ file: File; url: string }>();
  useEffect(() => {
    const url =
      file && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : undefined;
    let disposed = false;
    queueMicrotask(() => {
      if (!disposed) setPreview(file && url ? { file, url } : undefined);
    });
    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);
  return preview?.file === file ? preview?.url : undefined;
}
