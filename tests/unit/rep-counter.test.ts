import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isHandRaised, RepCounter, type Exercise, type Hint, type Joint, type Pose } from '@/lib/reps/counter';

const JOINTS = [0, 9, 10, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
type Clip = { time: number; pose: Pose | null }[];

/** The fixture README explains the format and where the movements come from. */
function load(name: string): Clip {
  const file = path.join(__dirname, '../fixtures/pose', `${name}.json`);
  const { fps, frames } = JSON.parse(readFileSync(file, 'utf8')) as { fps: number; frames: (number[] | null)[] };
  return frames.map((frame, i) => {
    if (!frame) return { time: 1000 + (i * 1000) / fps, pose: null };
    const pose: Joint[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
    JOINTS.forEach((joint, j) => {
      pose[joint] = { x: frame[j * 3] / 1000, y: frame[j * 3 + 1] / 1000, visibility: frame[j * 3 + 2] / 100 };
    });
    return { time: 1000 + (i * 1000) / fps, pose };
  });
}

function count(exercise: Exercise, clip: Clip): { reps: number; hints: Set<Hint> } {
  const counter = new RepCounter(exercise);
  const hints = new Set<Hint>();
  let reps = 0;
  for (const { time, pose } of clip) {
    const reading = counter.add(pose, time);
    reps = reading.reps;
    hints.add(reading.hint);
  }
  return { reps, hints };
}

const change = (clip: Clip, edit: (joint: Joint, frame: number) => Joint): Clip =>
  clip.map(({ time, pose }, frame) => ({ time, pose: pose && pose.map((joint) => edit(joint, frame)) }));

/** The same "random" numbers on every run. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

const REAL: [string, Exercise, number][] = [
  ['squat-side', 'squat', 6],
  ['squat-back', 'squat', 2],
  ['squat-front', 'squat', 7],
  ['squat-half', 'squat', 0],
  ['deadlift', 'squat', 0],
  ['pullup-static', 'squat', 0],
  ['pullup-back', 'pullup', 1],
  ['pullup-static', 'pullup', 2],
  ['squat-side', 'pullup', 0],
  ['squat-front', 'pullup', 0],
  ['hand-raised', 'pullup', 0],
];

describe('real movements', () => {
  it.each(REAL)('%s counted as %s: %i', (name, exercise, reps) => {
    expect(count(exercise, load(name)).reps).toBe(reps);
  });

  it.each(REAL)('%s counted as %s stays %i in a mirrored picture', (name, exercise, reps) => {
    expect(count(exercise, change(load(name), (joint) => ({ ...joint, x: 1.3 - joint.x }))).reps).toBe(reps);
  });

  it.each(REAL)('%s counted as %s stays %i when the person is half as big', (name, exercise, reps) => {
    const small = change(load(name), (joint) => ({ ...joint, x: joint.x / 2, y: 0.3 + joint.y / 2 }));
    expect(count(exercise, small).reps).toBe(reps);
  });

  it.each(REAL)('%s counted as %s stays %i with shaky joints and dropped pictures', (name, exercise, reps) => {
    const next = random(7);
    const shaky = change(load(name), (joint) => ({
      ...joint,
      x: joint.x + (next() - 0.5) * 0.01,
      y: joint.y + (next() - 0.5) * 0.01,
    })).filter(() => next() > 0.15);
    expect(count(exercise, shaky).reps).toBe(reps);
  });
});

describe('what the person is told', () => {
  it('asks for a deeper squat', () => {
    expect(count('squat', load('squat-half')).hints).toContain('go-lower');
  });

  it('asks for straight arms after a pull-up', () => {
    expect(count('pullup', load('pullup-static')).hints).toContain('arms-straight');
  });

  it('asks for a higher pull-up when the chin stays under the bar', () => {
    // Shrinks the way up to 60%, with the hands staying where they are.
    const clip = load('pullup-static');
    const hang = clip[150].pose as Pose;
    const low = clip.map(({ time, pose }) => ({
      time,
      pose:
        pose &&
        pose.map((joint, i) => (i === 15 || i === 16 ? joint : { ...joint, y: hang[i].y + 0.6 * (joint.y - hang[i].y) })),
    }));
    const { reps, hints } = count('pullup', low.slice(130));
    expect(reps).toBe(0);
    expect(hints).toContain('chin-higher');
  });

  it('says so when nobody is there', () => {
    expect(count('squat', [{ time: 1, pose: null }, { time: 900, pose: null }]).hints).toEqual(new Set(['not-visible']));
  });
});

describe('things that are not a repetition', () => {
  const standing = load('squat-side').slice(80, 81)[0].pose as Pose;
  const pose = (edit: (joint: Joint, i: number) => Joint): Pose => standing.map(edit);
  const hold = (still: Pose, from: number, frames: number): Clip =>
    Array.from({ length: frames }, (_, i) => ({ time: from + i * 50, pose: still }));

  it('lifting the knees', () => {
    const hipY = standing[23].y;
    const kneesUp = pose((joint, i) => (i === 25 || i === 26 ? { ...joint, y: hipY } : joint));
    const clip = [...hold(standing, 0, 30), ...hold(kneesUp, 1500, 20), ...hold(standing, 2500, 20)];
    expect(count('squat', clip).reps).toBe(0);
  });

  it('the phone sliding down', () => {
    const slid = pose((joint) => ({ ...joint, y: joint.y - 0.3 }));
    const { reps, hints } = count('squat', [...hold(standing, 0, 30), ...hold(slid, 1500, 4), ...hold(standing, 1700, 4)]);
    expect(reps).toBe(0);
    expect(hints).toContain('feet-moved');
  });

  it('standing with both arms up and then lowering them', () => {
    const clip = load('pullup-static').slice(130, 160);
    const hang = clip[25].pose as Pose;
    const lowering: Clip = Array.from({ length: 20 }, (_, i) => ({
      time: clip[29].time + (i + 1) * 100,
      pose: hang.map((joint, j) => (j >= 13 && j <= 16 ? { ...joint, y: joint.y + i * 0.03 } : joint)),
    }));
    expect(count('pullup', [...clip, ...lowering]).reps).toBe(0);
  });

  it.each([
    ['hanging from one hand, with the other out of sight', [14, 16]],
    ['a pull-up with the mouth out of sight', [9, 10]],
  ])('%s', (_, hidden) => {
    const clip = load('pullup-static').map(({ time, pose: seen }) => ({
      time,
      pose: seen && seen.map((joint, i) => (hidden.includes(i) ? { ...joint, visibility: 0.1 } : joint)),
    }));
    expect(count('pullup', clip).reps).toBe(0);
  });

  it('a break in the middle, when nobody can be seen', () => {
    const clip = load('squat-back');
    // Hidden from just after the lowest point until standing again.
    const hidden = clip.map((frame, i) => (i > 22 && i < 34 ? { ...frame, pose: null } : frame));
    expect(count('squat', hidden).reps).toBe(1);
  });
});

describe('the library that finds the joints', () => {
  const library = path.join(__dirname, '../../node_modules/@mediapipe/tasks-vision');

  it('is the last version that reports nothing to Google', () => {
    const wanted = JSON.parse(readFileSync(path.join(__dirname, '../../package.json'), 'utf8')) as { dependencies: Record<string, string> };
    expect(wanted.dependencies['@mediapipe/tasks-vision']).toBe('0.10.35');
    expect(readFileSync(path.join(library, 'vision_bundle.mjs'), 'utf8')).not.toContain('odml.pa.googleapis.com');
  });
});

describe('starting without touching the phone', () => {
  it('sees one raised hand', () => {
    const raised = load('hand-raised').map(({ pose }) => !!pose && isHandRaised(pose));
    expect(raised.slice(0, 8)).not.toContain(true);
    expect(raised.slice(30, 60).filter(Boolean).length).toBeGreaterThan(15);
  });

  it.each(['squat-side', 'squat-back', 'squat-half', 'pullup-static', 'deadlift'])('is not started by %s', (name) => {
    const raised = load(name).filter(({ pose }) => pose && isHandRaised(pose));
    expect(raised.length).toBeLessThan(5);
  });
});
