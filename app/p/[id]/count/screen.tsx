'use client';

import { useEffect, useState } from 'react';
import { useObjectUrl } from '@/components/object-url';
import { RepCamera, SetTitle, type FinishedSet } from '@/components/rep-camera';
import { storedIds } from '@/lib/owner-storage';
import { api, fetchPromise } from '@/lib/promise/client';
import { bestSet } from '@/lib/promise/climb';
import { currentPeriod, repsIn } from '@/lib/promise/status';
import { periodName } from '@/lib/promise/terms';
import type { PromiseView } from '@/lib/promise/types';
import type { Exercise } from '@/lib/reps/counter';

type Choice = 'number' | 'pictures' | 'clip';

export function CountScreen({ id }: { id: string }): React.ReactElement {
  const [promise, setPromise] = useState<PromiseView | null>(null);
  const [others, setOthers] = useState<PromiseView[]>([]);
  const [error, setError] = useState('');
  const [set, setSet] = useState<FinishedSet | null>(null);

  useEffect(() => {
    fetchPromise(id).then(setPromise, (cause: Error) => setError(cause.message));
    // A record has to beat the sets of all promises, as on the climb page. Without them it still counts.
    const ids = storedIds('owner').filter((other) => other !== id);
    void Promise.all(ids.map((other) => fetchPromise(other).catch(() => null))).then((all) => setOthers(all.filter((one) => one !== null)));
  }, [id]);

  const problem =
    error ||
    (promise && !promise.owner && 'Only the person who made this promise can count for it, on the device they made it with.') ||
    (promise && !promise.exercise && 'This promise is not about an exercise that the camera can count.') ||
    (promise && !promise.chain && 'Lock the stake first. Then you can start.') ||
    (promise?.chain && promise.chain.now >= promise.chain.votingEndsAt && 'This promise is over.');
  if (problem || !promise?.exercise || !promise.repsTarget) {
    return (
      <main className="mx-auto max-w-xl px-5 py-20 text-xl">
        <p>{problem || 'Loading…'}</p>
        <a className="mt-6 inline-block underline" href={`/p/${id}`}>
          Back to the promise
        </a>
      </main>
    );
  }

  return (
    <RepCamera
      exercise={promise.exercise}
      progress={{
        done: repsIn(promise, currentPeriod(promise)),
        target: promise.repsTarget,
        unit: periodName(promise.periodSeconds),
      }}
      best={bestSet([promise, ...others], promise.exercise)}
      back={{ href: `/p/${id}`, label: 'Back to the promise' }}
      onFinish={setSet}
    >
      {set && <Review id={id} exercise={promise.exercise} set={set} />}
    </RepCamera>
  );
}

function Review({ id, exercise, set }: { id: string; exercise: Exercise; set: FinishedSet }): React.ReactElement {
  const [choice, setChoice] = useState<Choice>('number');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { pictures, clip, clipCut } = set.recording;
  const picturesUrl = useObjectUrl(pictures);
  const clipUrl = useObjectUrl(clip);

  const send = async (): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.set('reps', String(set.reps));
      form.set('seconds', String(set.seconds));
      if (choice === 'pictures' && pictures) form.set('photo', pictures, 'set.jpg');
      if (choice === 'clip' && clip) form.set('clip', clip, 'set');
      await api(`/api/promises/${id}/evidence`, { method: 'POST', ownerOf: id, body: form });
      window.location.assign(`/p/${id}`);
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  };

  const options: { value: Choice; label: string; text: string; show: boolean }[] = [
    { value: 'number', label: 'Only the number', text: 'No picture leaves this phone.', show: true },
    { value: 'pictures', label: 'The number and a few pictures', text: 'What you see below.', show: !!pictures },
    {
      value: 'clip',
      label: 'The number and a clip',
      text: clipCut ? 'Small, without sound. Only the first part, because the set was long.' : 'Small, without sound.',
      show: !!clip,
    },
  ];

  return (
    <>
      <SetTitle set={set} exercise={exercise} />
      <fieldset className="mt-10">
        <legend className="label text-xl">What do you want to show your friends?</legend>
        <div className="space-y-3">
          {options
            .filter((option) => option.show)
            .map((option) => (
              <label key={option.value} className="choice">
                <input
                  type="radio"
                  name="show"
                  className="mt-1 accent-ink"
                  checked={choice === option.value}
                  onChange={() => setChoice(option.value)}
                />
                <span>
                  <b className="block">{option.label}</b>
                  <span className="text-sm text-soft">{option.text}</span>
                </span>
              </label>
            ))}
        </div>
      </fieldset>
      {choice === 'pictures' && picturesUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={picturesUrl} alt="Pictures from your set" className="mt-5 w-full rounded-xl border-2 border-ink" />
      )}
      {choice === 'clip' && clipUrl && (
        <video src={clipUrl} controls playsInline muted className="mt-5 max-h-96 rounded-xl border-2 border-ink" />
      )}
      <p className="mt-5 text-soft">
        {choice === 'number'
          ? 'Friends believe a number more easily with pictures. It is up to you.'
          : 'Anyone with the link to your promise can see it.'}
      </p>
      {error && (
        <p role="alert" className="mt-5 rounded-xl border-2 border-flag bg-white p-4 font-medium text-flag">
          {error}
        </p>
      )}
      <div className="mt-6 flex flex-wrap gap-3">
        <button type="button" className="btn-main" disabled={busy} onClick={() => void send()}>
          {busy ? 'Sending…' : 'Show my friends'}
        </button>
        <button type="button" className="btn-quiet" disabled={busy} onClick={() => window.location.reload()}>
          Throw it away and count again
        </button>
      </div>
    </>
  );
}
