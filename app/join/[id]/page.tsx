import { Shell } from '@/components/shell';
import { JoinForm } from './form';

export const metadata = { referrer: 'no-referrer' as const, robots: 'noindex' };

export default function JoinPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { code?: string | string[] };
}): React.ReactElement {
  const code = typeof searchParams.code === 'string' ? searchParams.code : '';
  return (
    <Shell>
      <JoinForm id={params.id} code={code} />
    </Shell>
  );
}
