import { Shell } from '@/components/shell';
import { NewPromiseForm } from './form';

// The address can hold a signed link to a Telegram group.
export const metadata = { referrer: 'no-referrer' as const };

export default function NewPromisePage({
  searchParams,
}: {
  searchParams: { chat?: string | string[] };
}): React.ReactElement {
  const chat = typeof searchParams.chat === 'string' ? searchParams.chat : undefined;
  return (
    <Shell>
      <h1 className="pt-6 text-4xl font-extrabold tracking-tight sm:text-5xl">Make a promise</h1>
      <p className="mt-3 text-lg text-soft">You can change your mind until you lock the stake. After that, nobody can.</p>
      <NewPromiseForm chatToken={chat} />
    </Shell>
  );
}
