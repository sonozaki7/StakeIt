import { Shell } from '@/components/shell';
import { PromiseScreen } from './screen';

// The link can hold a private voting key, so never pass it on to other sites.
export const metadata = { referrer: 'no-referrer' as const, robots: 'noindex' };

export default function PromisePage({ params }: { params: { id: string } }): React.ReactElement {
  return (
    <Shell>
      <PromiseScreen id={params.id} />
    </Shell>
  );
}
