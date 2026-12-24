import type { Exercise, Hint } from './counter';

export const EXERCISES: Record<Exercise, { one: string; many: string; setUp: string; begin: string }> = {
  squat: {
    one: 'squat',
    many: 'squats',
    setUp: 'Lean the phone against something low, two or three metres away. Your whole body has to be in the picture.',
    begin: 'Stand up straight.',
  },
  pullup: {
    one: 'pull-up',
    many: 'pull-ups',
    setUp: 'Put the phone in front of the bar, two or three metres away. The bar and your head have to stay in the picture.',
    begin: 'Hang from the bar with straight arms.',
  },
};

export const EXERCISE_NAMES = Object.keys(EXERCISES) as Exercise[];

export const HINTS: Record<Hint, string> = {
  'not-visible': 'I cannot see you. Step back a little.',
  'stand-straight': 'Stand up straight, with your feet in the picture.',
  hang: 'Hang with both hands on the bar and straight arms.',
  ready: 'Go!',
  'go-lower': 'Go lower.',
  'chin-higher': 'Chin over the bar.',
  'arms-straight': 'Straighten your arms.',
  'feet-moved': 'Keep your feet in one place.',
  counted: 'Good.',
};

export function repsText(reps: number, exercise: Exercise): string {
  return `${reps} ${reps === 1 ? EXERCISES[exercise].one : EXERCISES[exercise].many}`;
}

/** The title is locked in on the chain, so the target cannot be changed later. */
export function repsTitle(exercise: Exercise, target: number, period: string): string {
  return `do ${repsText(target, exercise)} every ${period}`;
}

export function secondsText(seconds: number): string {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  return `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} s` : ''}`;
}
