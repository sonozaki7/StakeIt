'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { loadPoseFinder, onEachPicture, openCamera, type Facing } from '@/lib/reps/camera';
import { isHandRaised, MAX_SET_REPS, RepCounter, type Exercise, type Hint, type Pose } from '@/lib/reps/counter';
import { SetRecorder, type Recording } from '@/lib/reps/recording';
import { EXERCISES, HINTS, repsText, secondsText } from '@/lib/reps/words';

const HAND_UP_MS = 400;
const COUNTDOWN = 3;
/** The set is over when nothing was counted for this long. */
const PAUSE_ENDS_SET_MS = 25_000;
const LONGEST_SET_MS = 30 * 60_000;
const SAME_HINT_AGAIN_MS = 4_000;
const BONES = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
];

type Stage = 'intro' | 'loading' | 'waiting' | 'countdown' | 'counting' | 'review';

export interface FinishedSet {
  reps: number;
  seconds: number;
  recording: Recording;
}

function say(text: string, enabled: boolean): void {
  if (!enabled || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const speech = new SpeechSynthesisUtterance(text);
    speech.lang = 'en';
    speech.rate = 1.15;
    window.speechSynthesis.speak(speech);
  } catch (cause) {
    console.error('Voice:', cause); // Counting also works in silence.
  }
}

function drawJoints(canvas: HTMLCanvasElement, video: HTMLVideoElement, pose: Pose | null): void {
  if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
  if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.clearRect(0, 0, canvas.width, canvas.height);
  if (!pose) return;
  const { height } = canvas;
  context.lineWidth = height / 70;
  context.lineCap = 'round';
  context.strokeStyle = '#F6D86B';
  for (const [from, to] of BONES) {
    if (Math.min(pose[from].visibility, pose[to].visibility) < 0.5) continue;
    context.beginPath();
    context.moveTo(pose[from].x * height, pose[from].y * height);
    context.lineTo(pose[to].x * height, pose[to].y * height);
    context.stroke();
  }
}

/** The flag climbs as the target gets closer. */
function Climb({ share }: { share: number }): React.ReactElement {
  const up = Math.max(0, Math.min(1, share));
  return (
    <svg viewBox="0 0 56 120" className="h-full max-h-40 w-auto" aria-hidden="true">
      <path d="M12 114 L22 8" stroke="#231F20" strokeWidth="6" strokeLinecap="round" />
      <g style={{ transform: `translate(${-7 * (1 - up)}px, ${74 * (1 - up)}px)`, transition: 'transform 400ms ease-out' }}>
        <path className={up === 1 ? 'flag-wave' : ''} d="M24 8 L56 25 L21 38 Z" fill="#BF4128" />
      </g>
    </svg>
  );
}

export function RepCamera({
  exercise,
  progress,
  best = 0,
  back,
  aside,
  onFinish,
  children,
}: {
  exercise: Exercise;
  /** Repetitions already shown for this week, and the target. */
  progress: { done: number; target: number; unit: string } | null;
  /** The best set so far. 0 if there is none. */
  best?: number;
  back: { href: string; label: string };
  aside?: React.ReactNode;
  onFinish: (set: FinishedSet) => void;
  /** What to show after the set. */
  children: React.ReactNode;
}): React.ReactElement {
  const words = EXERCISES[exercise];
  const [stage, setStage] = useState<Stage>('intro');
  const [error, setError] = useState('');
  const [reps, setReps] = useState(0);
  const [hint, setHint] = useState<Hint>('not-visible');
  const [left, setLeft] = useState(COUNTDOWN);
  const [facing, setFacing] = useState<Facing>('user');
  const [sound, setSound] = useState(true);

  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const meter = useRef<HTMLDivElement>(null);
  const soundOn = useRef(true);
  soundOn.current = sound;
  const stop = useRef<() => void>(() => undefined);
  const startNow = useRef<() => void>(() => undefined);
  const finishNow = useRef<() => void>(() => undefined);

  useEffect(() => () => stop.current(), []);

  const start = useCallback(
    async (wanted: Facing): Promise<void> => {
      stop.current();
      setError('');
      setStage('loading');
      setFacing(wanted);
      // Phones only let a page speak after a tap, and this is one.
      say('Getting ready', soundOn.current);

      let ended = false;
      const cleanUps: (() => void)[] = [];
      const end = (): void => {
        ended = true;
        cleanUps.splice(0).forEach((cleanUp) => cleanUp());
      };
      stop.current = end;

      try {
        const stream = await openCamera(wanted);
        cleanUps.push(() => stream.getTracks().forEach((track) => track.stop()));
        if (ended) return end();
        const finder = await loadPoseFinder();
        cleanUps.push(finder.close);
        const view = video.current;
        if (ended || !view) return end();
        view.srcObject = stream;
        cleanUps.push(() => {
          if (view.srcObject === stream) view.srcObject = null;
        });
        await view.play();
        if (ended) return end();
        // Keeps the screen on during the set. Not every browser can.
        const lock = await navigator.wakeLock?.request('screen').catch(() => null);
        cleanUps.push(() => void lock?.release().catch(() => undefined));
        if (ended) return end();

        let counter: RepCounter | null = null;
        let recorder: SetRecorder | null = null;
        let handSince = 0;
        let goAt = 0;
        let secondsSaid = 0;
        let firstAt = 0;
        let lastRepAt = 0;
        let count = 0;
        let turned = false;
        let lastHint: Hint | null = null;
        let hintSaidAt = 0;
        cleanUps.push(() => void recorder?.finish());

        const countDown = (now: number): void => {
          if (goAt) return;
          goAt = now + COUNTDOWN * 1000;
          setStage('countdown');
        };
        startNow.current = () => countDown(performance.now());

        const finish = async (): Promise<void> => {
          const current = recorder;
          recorder = null;
          counter = null;
          if (!current) return;
          const saved = current.finish();
          // Stop the camera before waiting, or the next picture would start a new set.
          end();
          const recording = await saved;
          const seconds = Math.max(1, Math.round((lastRepAt - firstAt) / 1000));
          if (count === 0) {
            setStage('intro');
            setError(`I did not see a full ${words.one}. Check where the phone stands and try again.`);
            return;
          }
          say(`Done. ${repsText(count, exercise)}.`, soundOn.current);
          setStage('review');
          onFinish({ reps: count, seconds, recording });
        };
        finishNow.current = () => void finish();

        const look = (now: number): void => {
          const pose = finder.find(view, now);
          if (overlay.current) drawJoints(overlay.current, view, pose);

          if (!goAt) {
            setHint(pose ? 'ready' : 'not-visible');
            if (!pose || !isHandRaised(pose)) handSince = 0;
            else if (!handSince) handSince = now;
            else if (now - handSince >= HAND_UP_MS) countDown(now);
            return;
          }
          if (!counter && !recorder) {
            const seconds = Math.ceil((goAt - now) / 1000);
            if (seconds > 0) {
              if (seconds !== secondsSaid) say(String(seconds), soundOn.current);
              secondsSaid = seconds;
              setLeft(seconds);
              return;
            }
            counter = new RepCounter(exercise);
            recorder = new SetRecorder(view);
            setReps(0);
            setStage('counting');
            say(words.begin, soundOn.current);
          }
          if (!counter || !recorder) return;

          const reading = counter.add(pose, now);
          setHint(reading.hint);
          if (meter.current) meter.current.style.transform = `scaleX(${reading.progress})`;
          if (reading.hint === 'ready' && !firstAt) firstAt = now;
          if (reading.progress >= 1 && !turned) {
            turned = true;
            recorder.turningPoint();
          } else if (reading.progress < 0.5) turned = false;

          if (reading.reps > count) {
            count = reading.reps;
            lastRepAt = now;
            recorder.counted(count);
            setReps(count);
            say(best > 0 && count === best + 1 ? `${count}. New best set!` : String(count), soundOn.current);
          } else if (reading.hint !== lastHint || now - hintSaidAt > SAME_HINT_AGAIN_MS) {
            const worthSaying = !['ready', 'counted', 'arms-straight'].includes(reading.hint);
            const said = reading.hint === lastHint && ['go-lower', 'chin-higher'].includes(reading.hint);
            if (worthSaying && !said && now - hintSaidAt > SAME_HINT_AGAIN_MS) {
              hintSaidAt = now;
              say(HINTS[reading.hint], soundOn.current);
            }
          }
          lastHint = reading.hint;
          const over = (count > 0 && now - lastRepAt > PAUSE_ENDS_SET_MS) || now - goAt > LONGEST_SET_MS;
          if (over || count >= MAX_SET_REPS) void finish();
        };

        // Another app or a phone call can take the camera away. Keep what was counted so far.
        stream.getVideoTracks()[0].addEventListener('ended', () => {
          if (ended) return;
          if (recorder) return void finish();
          end();
          setStage('intro');
          setError('The camera was turned off. Please try again.');
        });

        cleanUps.push(
          onEachPicture(view, (now) => {
            if (ended) return;
            try {
              look(now);
            } catch (cause) {
              console.error('Rep counter:', cause);
              end();
              setStage('intro');
              setError('The counter stopped. Please try again.');
            }
          })
        );
        setStage('waiting');
      } catch (cause) {
        end();
        if (stop.current !== end) return; // A newer try has taken over.
        setStage('intro');
        setError((cause as Error).message);
      }
    },
    [best, exercise, onFinish, words]
  );

  const live = stage === 'waiting' || stage === 'countdown' || stage === 'counting';
  const total = (progress?.done ?? 0) + reps;

  return (
    <div className={`flex min-h-dvh flex-col ${live ? 'h-dvh bg-ink text-paper' : ''}`}>
      <header className="flex items-center justify-between gap-4 px-5 py-3">
        <a href={back.href} className="flex min-h-11 items-center underline-offset-4 hover:underline">
          ← {back.label}
        </a>
        {live && (
          <div className="flex gap-2">
            <button type="button" className="min-h-11 px-3 font-semibold" aria-pressed={sound} onClick={() => setSound(!sound)}>
              {sound ? 'Voice on' : 'Voice off'}
            </button>
            {stage === 'waiting' && (
              <button
                type="button"
                className="min-h-11 px-3 font-semibold"
                onClick={() => void start(facing === 'user' ? 'environment' : 'user')}
              >
                Other camera
              </button>
            )}
          </div>
        )}
      </header>

      {(stage === 'intro' || stage === 'loading') && (
        <main className="mx-auto w-full max-w-xl flex-1 px-5 pb-16 pt-8">
          <h1 className="text-5xl font-extrabold leading-none tracking-tight sm:text-6xl">
            Your phone counts your {words.many}.
          </h1>
          <p className="mt-6 text-xl leading-relaxed">{words.setUp}</p>
          <p className="mt-4 text-lg leading-relaxed">
            Then raise one hand. It counts out loud, so you do not have to look at the screen.
          </p>
          {error && (
            <p role="alert" className="mt-6 rounded-xl border-2 border-flag bg-white p-4 font-medium text-flag">
              {error}
            </p>
          )}
          <button type="button" className="btn-main mt-8 px-8 text-lg" disabled={stage === 'loading'} onClick={() => void start(facing)}>
            {stage === 'loading' ? 'Getting ready…' : 'Turn on the camera'}
          </button>
          <p className="mt-6 border-t-2 border-ink pt-4">
            <b>The video stays on this phone.</b> The counting happens here, without the microphone and without a server. After the set
            you decide what your friends get to see.
          </p>
          <p className="mt-2 text-sm text-soft">The first time, this loads about 10 MB.</p>
          {aside && <p className="mt-6">{aside}</p>}
        </main>
      )}

      <div className={live ? 'relative min-h-0 flex-1' : 'hidden'}>
        <video
          ref={video}
          playsInline
          muted
          className={`absolute inset-0 h-full w-full object-contain ${facing === 'user' ? '-scale-x-100' : ''}`}
        />
        <canvas
          ref={overlay}
          aria-hidden="true"
          className={`absolute inset-0 h-full w-full object-contain ${facing === 'user' ? '-scale-x-100' : ''}`}
        />
        {stage === 'countdown' && (
          <p className="absolute inset-0 grid place-items-center text-[12rem] font-extrabold leading-none text-straw">{left}</p>
        )}
      </div>

      {live && (
        <section className="bg-straw px-5 pb-6 pt-4 text-ink">
          <div className="mx-auto max-w-3xl">
            {stage === 'counting' ? (
              <>
                <div className="flex items-end justify-between gap-4">
                  <p className="font-extrabold leading-[0.8] tracking-tighter">
                    <span className="text-[8.5rem] tabular-nums sm:text-[11rem]" data-testid="reps">
                      {reps}
                    </span>
                    <span className="sr-only"> {words.many}</span>
                  </p>
                  {progress && <Climb share={total / progress.target} />}
                </div>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-ink/15">
                  <div ref={meter} className="h-full origin-left bg-ink" style={{ transform: 'scaleX(0)' }} />
                </div>
                <div className="mt-3 flex items-center justify-between gap-4">
                  <p className="text-lg font-semibold">
                    {best > 0 && reps > best ? 'New best set!' : HINTS[hint]}
                    {progress && (
                      <span className="block text-base font-normal">
                        {total} of {progress.target} this {progress.unit}
                      </span>
                    )}
                  </p>
                  <button type="button" className="btn-main shrink-0" onClick={() => finishNow.current()}>
                    Finish
                  </button>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-2xl font-bold">
                  {stage === 'countdown' ? 'Get ready.' : hint === 'not-visible' ? HINTS['not-visible'] : 'Raise one hand to start.'}
                </p>
                {stage === 'waiting' && (
                  <button type="button" className="btn-quiet" onClick={() => startNow.current()}>
                    Start in {COUNTDOWN} seconds
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {stage === 'review' && <main className="mx-auto w-full max-w-2xl flex-1 px-5 pb-16 pt-8">{children}</main>}
    </div>
  );
}

export function SetTitle({ set, exercise }: { set: FinishedSet; exercise: Exercise }): React.ReactElement {
  return (
    <>
      <h1 className="text-6xl font-extrabold leading-none tracking-tight sm:text-7xl">{repsText(set.reps, exercise)}</h1>
      <p className="mt-3 text-xl">in {secondsText(set.seconds)}</p>
    </>
  );
}
