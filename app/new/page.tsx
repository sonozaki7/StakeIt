import { Shell } from '@/components/shell';
import { EXERCISE_NAMES } from '@/lib/reps/words';
import { NewPromiseForm } from './form';

// The address can hold a signed link to a Telegram group.
export const metadata = { referrer: 'no-referrer' as const };

export default async function NewPromisePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<React.ReactElement> {
  const { chat, exercise, reps } = await searchParams;
  const count = Math.floor(Number(reps));
  return (
    <Shell>
      <h1 className="pt-6 text-4xl font-extrabold tracking-tight sm:text-5xl">Make a promise</h1>
      <p className="mt-3 text-lg text-soft">You can change your mind until you lock the stake. After that, nobody can.</p>
      <NewPromiseForm
        chatToken={typeof chat === 'string' ? chat : undefined}
        firstExercise={EXERCISE_NAMES.find((name) => name === exercise)}
        firstReps={count >= 1 && count <= 10_000 ? count : undefined}
      />
    </Shell>
  );
}
