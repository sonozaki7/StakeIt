'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { isReclaimUrl } from '@/lib/reclaim-url';

function VerifyRedirect(): React.ReactElement {
  const redirect = useSearchParams().get('redirect');
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    if (redirect && isReclaimUrl(redirect)) window.location.replace(redirect);
    else setBlocked(true);
  }, [redirect]);

  return (
    <p className="text-lg text-gray-700">
      {blocked ? 'This verification link is not valid.' : 'Opening verification…'}
    </p>
  );
}

export default function VerifyRedirectPage(): React.ReactElement {
  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50">
      <Suspense>
        <VerifyRedirect />
      </Suspense>
    </main>
  );
}
