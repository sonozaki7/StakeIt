/**
 * Counts squats and pull-ups from body joints, one picture at a time. No camera
 * and no browser in here, so it can be tested with recorded movements.
 *
 * It compares heights rather than joint angles, which change with where the
 * phone stands. "The hips came down to the knees" does not. Only straight arms
 * are recognised by their angle.
 */
export type Exercise = 'squat' | 'pullup';

/** x and y are both measured in picture heights. y grows downwards. */
export interface Joint {
  x: number;
  y: number;
  /** 0 to 1: how sure the model is that it sees this joint. */
  visibility: number;
}

/** 33 joints, in the order MediaPipe uses. */
export type Pose = readonly Joint[];

export type Hint =
  | 'not-visible'
  | 'stand-straight'
  | 'hang'
  | 'ready'
  | 'go-lower'
  | 'chin-higher'
  | 'arms-straight'
  | 'feet-moved'
  | 'counted';

export interface Reading {
  reps: number;
  hint: Hint;
  /** 0 at the start of a repetition, 1 when it is deep or high enough. */
  progress: number;
}

export const JOINT = {
  nose: 0,
  mouth: [9, 10],
  shoulder: [11, 12],
  elbow: [13, 14],
  wrist: [15, 16],
  hip: [23, 24],
  knee: [25, 26],
  ankle: [27, 28],
} as const;

/** The most repetitions one set can have. The server refuses more. */
export const MAX_SET_REPS = 1000;

const VISIBLE = 0.5;
const SMOOTHING_MS = 70;
/** A joint may be hidden this long before the repetition is dropped. */
const LOST_MS = 700;
/** Somebody has to stand or hang still for a moment before counting starts. */
const SETTLE_MS = 500;
const STILL = 0.12;
/** How quickly the counter accepts a new place to stand or hang, between repetitions. */
const FOLLOW_MS = 400;

const SQUAT = {
  /** Height of the hips above the knees, compared to standing. 0 means level with the knees. */
  deep: 0.3,
  leaving: 0.75,
  standing: 0.85,
  /** The shoulders have to come down too, by this share of the leg. Lifting the knees is not a squat. */
  shoulderDrop: 0.25,
  feetMayMove: 0.25,
  minMs: 600,
};

const PULLUP = {
  /** Height of the bar above the shoulders, compared to hanging. */
  leaving: 0.8,
  hanging: 0.88,
  /** How far the mouth has to get above the wrists, as a share of the arm. That puts the chin at the bar. */
  mouthOverWrists: 0.1,
  handsMayMove: 0.25,
  straightElbow: 140,
  minMs: 350,
};

interface Spot {
  x: number;
  y: number;
  seen: boolean;
}

/** The middle of the left and right joint, or just the one that is visible. */
function middle(pose: Pose, [left, right]: readonly [number, number]): Spot {
  const a = pose[left];
  const b = pose[right];
  const seen = Math.max(a.visibility, b.visibility) >= VISIBLE;
  // From the side one of the two is hidden, and its place is a guess.
  if (a.visibility >= VISIBLE && b.visibility < VISIBLE) return { x: a.x, y: a.y, seen };
  if (b.visibility >= VISIBLE && a.visibility < VISIBLE) return { x: b.x, y: b.y, seen };
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, seen };
}

function distance(a: Spot | Joint, b: Spot | Joint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function elbowAngle(pose: Pose): number {
  const angles = [0, 1]
    .filter((side) => pose[JOINT.elbow[side]].visibility >= VISIBLE)
    .map((side) => {
      const elbow = pose[JOINT.elbow[side]];
      const shoulder = pose[JOINT.shoulder[side]];
      const wrist = pose[JOINT.wrist[side]];
      const cosine =
        ((shoulder.x - elbow.x) * (wrist.x - elbow.x) + (shoulder.y - elbow.y) * (wrist.y - elbow.y)) /
        (distance(shoulder, elbow) * distance(wrist, elbow) || 1);
      return (Math.acos(Math.max(-1, Math.min(1, cosine))) * 180) / Math.PI;
    });
  return angles.length ? Math.max(...angles) : 0;
}

/** True while exactly one hand is held above the head. Used to start without touching the phone. */
export function isHandRaised(pose: Pose): boolean {
  const nose = pose[JOINT.nose];
  const up = [0, 1].map((side) => {
    const wrist = pose[JOINT.wrist[side]];
    return wrist.visibility >= VISIBLE && wrist.y < nose.y - 0.3 * distance(nose, middle(pose, JOINT.shoulder));
  });
  const down = [0, 1].map((side) => pose[JOINT.wrist[side]].y > pose[JOINT.shoulder[side]].y);
  return nose.visibility >= VISIBLE && ((up[0] && down[1]) || (up[1] && down[0]));
}

export class RepCounter {
  private reps = 0;
  private hint: Hint = 'not-visible';
  private progress = 0;
  private smooth: Joint[] | null = null;
  private lastTime = 0;
  private lastSeen = 0;

  private phase: 'find' | 'ready' | 'moving' | 'returning' = 'find';
  private settling: { since: number; y: number } | null = null;
  private startedAt = 0;
  private reached = false;
  /** What standing or hanging looks like for this person, from this camera. */
  private rest = { length: 0, thigh: 0, shoulderY: 0, x: 0, y: 0 };

  constructor(readonly exercise: Exercise) {}

  /** Times are in milliseconds and must go up. */
  add(pose: Pose | null, time: number): Reading {
    const elapsed = this.lastTime ? time - this.lastTime : 0;
    if (!pose || elapsed > LOST_MS) {
      if (time - this.lastSeen > LOST_MS) this.reset('not-visible');
      if (!pose) return this.reading();
    }
    this.lastTime = time;

    const share = this.smooth ? 1 - Math.exp(-elapsed / SMOOTHING_MS) : 1;
    const before = this.smooth ?? pose;
    this.smooth = pose.map((joint, i) => ({
      x: before[i].x + share * (joint.x - before[i].x),
      y: before[i].y + share * (joint.y - before[i].y),
      visibility: joint.visibility,
    }));

    const follow = 1 - Math.exp(-elapsed / FOLLOW_MS);
    if (this.exercise === 'squat') this.squat(this.smooth, time, follow);
    else this.pullup(this.smooth, time, follow);
    return this.reading();
  }

  private reading(): Reading {
    return { reps: this.reps, hint: this.hint, progress: this.progress };
  }

  private reset(hint: Hint): void {
    this.phase = 'find';
    this.settling = null;
    this.reached = false;
    this.progress = 0;
    this.smooth = null;
    this.hint = hint;
  }

  private lost(time: number): void {
    if (time - this.lastSeen > LOST_MS) this.reset('not-visible');
  }

  /** True once somebody has held the starting position. The model sometimes sees bodies in things; those jump around. */
  private settled(inPosition: boolean, y: number, length: number, time: number): boolean {
    if (!inPosition) {
      this.settling = null;
      return false;
    }
    if (!this.settling || Math.abs(y - this.settling.y) > STILL * length) this.settling = { since: time, y };
    return time - this.settling.since >= SETTLE_MS;
  }

  private count(): void {
    this.reps += 1;
    this.hint = 'counted';
  }

  private squat(pose: Pose, time: number, follow: number): void {
    const shoulder = middle(pose, JOINT.shoulder);
    const hip = middle(pose, JOINT.hip);
    const knee = middle(pose, JOINT.knee);
    const ankle = middle(pose, JOINT.ankle);
    if (![shoulder, hip, knee, ankle].every((spot) => spot.seen)) return this.lost(time);
    this.lastSeen = time;

    const thigh = knee.y - hip.y;
    const leg = ankle.y - hip.y;
    const upright = thigh > 0.9 * distance(knee, hip) && ankle.y - knee.y > 0.85 * distance(ankle, knee) && hip.y > shoulder.y;

    if (this.phase === 'find') {
      if (this.hint === 'not-visible') this.hint = 'stand-straight';
      if (!this.settled(upright, shoulder.y, leg, time)) return;
      this.rest = { length: leg, thigh, shoulderY: shoulder.y, x: ankle.x, y: ankle.y };
      this.phase = 'ready';
      this.hint = 'ready';
      return;
    }

    const feetMoved = Math.hypot(ankle.x - this.rest.x, ankle.y - this.rest.y) > SQUAT.feetMayMove * this.rest.length;
    if (feetMoved) return this.reset('feet-moved');

    const height = thigh / this.rest.thigh;
    this.progress = Math.max(0, Math.min(1, (1 - height) / (1 - SQUAT.deep)));

    if (this.phase === 'ready') {
      if (height < SQUAT.leaving) {
        this.phase = 'moving';
        this.startedAt = time;
        this.reached = false;
      } else if (upright) {
        // People often shift their feet a little just before they go down.
        const toward = (from: number, to: number): number => from + follow * (to - from);
        this.rest = {
          length: toward(this.rest.length, leg),
          thigh: toward(this.rest.thigh, thigh),
          shoulderY: toward(this.rest.shoulderY, shoulder.y),
          x: toward(this.rest.x, ankle.x),
          y: toward(this.rest.y, ankle.y),
        };
      }
      return;
    }

    if (height < SQUAT.deep && shoulder.y - this.rest.shoulderY > SQUAT.shoulderDrop * this.rest.length) {
      this.reached = true;
    }
    if (height > SQUAT.standing) {
      if (this.reached && time - this.startedAt >= SQUAT.minMs) this.count();
      else this.hint = 'go-lower';
      this.phase = 'ready';
    }
  }

  private pullup(pose: Pose, time: number, follow: number): void {
    const shoulder = middle(pose, JOINT.shoulder);
    const wrist = middle(pose, JOINT.wrist);
    const mouth = middle(pose, JOINT.mouth);
    if (!shoulder.seen) return this.lost(time);
    this.lastSeen = time;

    if (this.phase === 'find') {
      if (this.hint === 'not-visible') this.hint = 'hang';
      const length = shoulder.y - wrist.y;
      const handsUp = JOINT.wrist.every((i) => pose[i].visibility >= VISIBLE && pose[i].y < pose[JOINT.nose].y);
      const hanging = handsUp && length > 0 && elbowAngle(pose) > PULLUP.straightElbow;
      if (!this.settled(hanging, shoulder.y, length, time)) return;
      this.rest = { length, thigh: 0, shoulderY: shoulder.y, x: wrist.x, y: wrist.y };
      this.phase = 'ready';
      this.hint = 'ready';
      return;
    }

    // Behind the head or the bar the hands are often hidden. They cannot go anywhere without letting go,
    // so the bar stays where it was until the hands are clearly seen somewhere else.
    const bothSeen = JOINT.wrist.every((i) => pose[i].visibility >= VISIBLE);
    const handsMoved =
      bothSeen && Math.hypot(wrist.x - this.rest.x, wrist.y - this.rest.y) > PULLUP.handsMayMove * this.rest.length;
    if (handsMoved) return this.reset('hang');

    const height = (shoulder.y - this.rest.y) / this.rest.length;
    this.progress = Math.max(0, Math.min(1, (1 - height) / 0.7));

    if (this.phase === 'ready') {
      if (height < PULLUP.leaving) {
        this.phase = 'moving';
        this.startedAt = time;
      } else if (bothSeen && elbowAngle(pose) > PULLUP.straightElbow) {
        // Shoulders sink a little further after the first moments on the bar.
        this.rest.length = Math.max(this.rest.length, shoulder.y - wrist.y);
        this.rest.y += follow * (wrist.y - this.rest.y);
        this.rest.x += follow * (wrist.x - this.rest.x);
      }
      return;
    }

    if (this.phase === 'moving') {
      if (mouth.seen && this.rest.y - mouth.y > PULLUP.mouthOverWrists * this.rest.length && time - this.startedAt >= PULLUP.minMs) {
        this.count();
        this.phase = 'returning';
      } else if (height > PULLUP.hanging) {
        this.hint = 'chin-higher';
        this.phase = 'ready';
      }
      return;
    }

    if (height > PULLUP.hanging) this.phase = 'ready';
    else if (height > 0.5 && height < PULLUP.leaving) this.hint = 'arms-straight';
  }
}
