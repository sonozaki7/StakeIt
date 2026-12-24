import { useEffect, useState } from 'react';

/** A link to a file that is only in this browser. */
export function useObjectUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return setUrl(null);
    const link = URL.createObjectURL(blob);
    setUrl(link);
    return () => URL.revokeObjectURL(link);
  }, [blob]);
  return url;
}
