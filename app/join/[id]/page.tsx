import { Shell } from '@/components/shell';
import { JoinForm } from './form';

export const metadata = { referrer: 'no-referrer' as const, robots: 'noindex' };

export default async function JoinPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ code?: string | string[] }>;
}): Promise<React.ReactElement> {
  const { id } = await params;
  const { code } = await searchParams;
  return (
    <Shell>
      <JoinForm id={id} code={typeof code === 'string' ? code : ''} />
    </Shell>
  );
}
