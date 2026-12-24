import type { Metadata } from 'next';
import { EXERCISE_NAMES } from '@/lib/reps/words';
import { PracticeScreen } from './screen';

export const metadata: Metadata = {
  title: 'Count squats and pull-ups with your camera – StakeIt',
  description: 'Your phone counts out loud. The video stays on the phone.',
};

export default async function CountPage({
  searchParams,
}: {
  searchParams: Promise<{ exercise?: string }>;
}): Promise<React.ReactElement> {
  const { exercise } = await searchParams;
  return <PracticeScreen exercise={EXERCISE_NAMES.find((name) => name === exercise) ?? 'squat'} />;
}
