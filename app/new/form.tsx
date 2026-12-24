'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { daysIn, findAccount, githubTitle } from '@/lib/github';
import { saveOwnerToken, storageWorks } from '@/lib/owner-storage';
import { api } from '@/lib/promise/client';
import { periodName, plural, type FailureKind } from '@/lib/promise/terms';
import type { Exercise } from '@/lib/reps/counter';
import { EXERCISE_NAMES, EXERCISES, repsTitle } from '@/lib/reps/words';

const DAY = 86_400;
const RHYTHMS = [
  { seconds: 7 * DAY, voting: 3 * DAY, label: 'Every week', hint: 'Friends vote once a week' },
  { seconds: DAY, voting: DAY, label: 'Every day', hint: 'Friends vote once a day' },
  { seconds: 120, voting: 180, label: 'Practice', hint: 'Rounds of 2 minutes, to try it out' },
];
const LOCKS = [30, 90, 180, 365];

type Kind = 'own' | 'github' | Exercise;
const KINDS: { kind: Kind; name: string; hint: string }[] = [
  { kind: 'own', name: 'Anything', hint: 'In your own words' },
  ...EXERCISE_NAMES.map((kind) => ({ kind, name: EXERCISES[kind].many, hint: 'Your phone counts them' })),
  { kind: 'github', name: 'Code', hint: 'GitHub shows your public work' },
];

export function NewPromiseForm({
  chatToken,
  firstExercise = null,
  firstReps = 50,
}: {
  chatToken?: string;
  firstExercise?: Exercise | null;
  firstReps?: number;
}): React.ReactElement {
  const router = useRouter();
  const [ownTitle, setOwnTitle] = useState('');
  const [kind, setKind] = useState<Kind>(firstExercise ?? 'own');
  const [account, setAccount] = useState('');
  const [days, setDays] = useState(4);
  const [reps, setReps] = useState(firstReps);
  const [ownerName, setOwnerName] = useState('');
  const [rhythm, setRhythm] = useState(RHYTHMS[0]);
  const [periods, setPeriods] = useState(4);
  const [slips, setSlips] = useState(1);
  const [stakeEth, setStakeEth] = useState('0.001');
  const [failure, setFailure] = useState<FailureKind>('burn');
  const [address, setAddress] = useState('');
  const [lockDays, setLockDays] = useState(90);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const unit = periodName(rhythm.seconds);
  const allowed = Math.min(slips, periods - 1);
  const required = periods - allowed;
  const exercise = kind === 'own' || kind === 'github' ? null : kind;
  const mostDays = daysIn(rhythm.seconds);
  const github = kind === 'github' ? { name: account.trim() || '…', days: Math.min(days, mostDays) } : null;
  const title = exercise ? repsTitle(exercise, reps, unit) : github ? githubTitle(github, rhythm.seconds) : ownTitle;

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      // Only this browser will know that the promise is yours, so check that it can remember.
      if (!storageWorks()) throw new Error('This browser does not keep data. Leave private browsing, or allow storage for this site.');
      const found = github && { ...github, name: await findAccount(github.name) };
      const { id, ownerToken } = await api<{ id: string; ownerToken: string }>('/api/promises', {
        method: 'POST',
        body: JSON.stringify({
          title: kind === 'own' ? title : '',
          exercise,
          repsTarget: exercise ? reps : null,
          github: found,
          ownerName,
          periodSeconds: rhythm.seconds,
          votingSeconds: rhythm.voting,
          periods,
          requiredKept: required,
          stakeEth: stakeEth.trim(),
          failureKind: failure,
          failureAddress: failure === 'address' ? address.trim() : null,
          lockSeconds: failure === 'lock' ? lockDays * DAY : 0,
          chatToken,
        }),
      });
      saveOwnerToken(id, ownerToken);
      router.push(`/p/${id}`);
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-10 grid gap-10 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-10">
        <div>
          <fieldset>
            <legend className="label">What do you promise?</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {KINDS.map((option) => (
                <label key={option.kind} className="choice">
                  <input
                    type="radio"
                    name="kind"
                    className="mt-1 accent-ink"
                    checked={kind === option.kind}
                    onChange={() => setKind(option.kind)}
                  />
                  <span>
                    <b className="block first-letter:uppercase">{option.name}</b>
                    <span className="text-sm text-soft">{option.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {kind === 'github' && (
            <div className="mt-6 grid gap-6 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="account">
                  My name on GitHub
                </label>
                <input
                  id="account"
                  className="field"
                  maxLength={39}
                  required
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={account}
                  onChange={(e) => setAccount(e.target.value)}
                />
              </div>
              {mostDays > 1 && (
                <div>
                  <label className="label" htmlFor="days">
                    On how many days every {unit}?
                  </label>
                  <input
                    id="days"
                    type="number"
                    className="field"
                    min={1}
                    max={mostDays}
                    required
                    value={Math.min(days, mostDays)}
                    onChange={(e) => setDays(Math.max(1, Math.min(mostDays, Math.floor(Number(e.target.value)) || 1)))}
                  />
                </div>
              )}
              <p className="text-sm text-soft sm:col-span-2">
                Pushes, new branches and new pull requests in public repositories count. Work in private ones does not show up.
              </p>
            </div>
          )}
          {exercise && (
            <div className="mt-6">
              <label className="label" htmlFor="reps">
                How many {EXERCISES[exercise].many} every {unit}?
              </label>
              <input
                id="reps"
                type="number"
                className="field text-xl"
                min={1}
                max={10_000}
                required
                value={reps || ''}
                onChange={(e) => setReps(Math.max(0, Math.min(10_000, Math.floor(Number(e.target.value)) || 0)))}
              />
              <p className="mt-2 text-sm text-soft">
                You can split them over as many sets as you like.{' '}
                <a className="underline" href={`/count?exercise=${exercise}`} target="_blank">
                  Try the counter first
                </a>
              </p>
            </div>
          )}
          {kind === 'own' && (
            <div className="mt-6">
              <label className="label" htmlFor="title">
                I promise to
              </label>
              <textarea
                id="title"
                className="field text-xl"
                rows={2}
                maxLength={140}
                required
                placeholder="run three times a week"
                value={ownTitle}
                onChange={(e) => setOwnTitle(e.target.value)}
              />
            </div>
          )}
        </div>

        <div>
          <label className="label" htmlFor="name">
            My name, as my friends know me
          </label>
          <input
            id="name"
            className="field"
            maxLength={40}
            required
            autoComplete="given-name"
            value={ownerName}
            onChange={(e) => setOwnerName(e.target.value)}
          />
        </div>

        <fieldset>
          <legend className="label">How often should your friends judge you?</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {RHYTHMS.map((option) => (
              <label key={option.label} className="choice">
                <input
                  type="radio"
                  name="rhythm"
                  className="mt-1 accent-ink"
                  checked={rhythm === option}
                  onChange={() => setRhythm(option)}
                />
                <span>
                  <b className="block">{option.label}</b>
                  <span className="text-sm text-soft">{option.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="periods">
              How many {unit}s?
            </label>
            <input
              id="periods"
              type="number"
              className="field"
              min={1}
              max={52}
              required
              value={periods}
              onChange={(e) => setPeriods(Math.max(1, Math.min(52, Number(e.target.value) || 1)))}
            />
          </div>
          <div>
            <label className="label" htmlFor="slips">
              How many may you miss?
            </label>
            <input
              id="slips"
              type="number"
              className="field"
              min={0}
              max={periods - 1}
              required
              value={allowed}
              onChange={(e) => setSlips(Math.max(0, Number(e.target.value) || 0))}
            />
          </div>
        </div>

        <div>
          <label className="label" htmlFor="stake">
            Your stake, in test ETH
          </label>
          <input
            id="stake"
            className="field"
            inputMode="decimal"
            required
            value={stakeEth}
            onChange={(e) => setStakeEth(e.target.value)}
          />
          <p className="mt-2 text-sm text-soft">Pick an amount you would hate to lose. The limit is 0.05.</p>
        </div>

        <fieldset>
          <legend className="label">If you break your promise, the stake should</legend>
          <div className="space-y-3">
            <label className="choice">
              <input
                type="radio"
                name="failure"
                className="mt-1 accent-ink"
                checked={failure === 'burn'}
                onChange={() => setFailure('burn')}
              />
              <span>
                <b className="block">Be burned</b>
                <span className="text-sm text-soft">Gone for good. Nobody gets it.</span>
              </span>
            </label>
            <label className="choice">
              <input
                type="radio"
                name="failure"
                className="mt-1 accent-ink"
                checked={failure === 'lock'}
                onChange={() => setFailure('lock')}
              />
              <span>
                <b className="block">Be locked away</b>
                <span className="text-sm text-soft">You get it back, but only after a long wait.</span>
              </span>
            </label>
            {failure === 'lock' && (
              <select
                aria-label="Lock it for"
                className="field"
                value={lockDays}
                onChange={(e) => setLockDays(Number(e.target.value))}
              >
                {LOCKS.map((days) => (
                  <option key={days} value={days}>
                    {days} days
                  </option>
                ))}
              </select>
            )}
            <label className="choice">
              <input
                type="radio"
                name="failure"
                className="mt-1 accent-ink"
                checked={failure === 'address'}
                onChange={() => setFailure('address')}
              />
              <span>
                <b className="block">Go to an address I choose</b>
                <span className="text-sm text-soft">
                  For example a charity. We cannot check who owns it, so copy it from their own website.
                </span>
              </span>
            </label>
            {failure === 'address' && (
              <input
                aria-label="Address that gets the stake"
                className="field font-mono text-base"
                placeholder="0x…"
                required
                spellCheck={false}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            )}
          </div>
        </fieldset>
      </div>

      <aside className="h-fit rounded-2xl bg-straw p-6 lg:sticky lg:top-6">
        <h2 className="font-bold">Your promise</h2>
        <p className="mt-3 text-lg leading-snug">
          {ownerName || 'I'} will <b>{title || '…'}</b> for {plural(periods, unit)}.
        </p>
        <p className="mt-3">
          {required === periods ? `Every ${unit} counts.` : `At least ${required} of ${periods} must be kept.`} Then all{' '}
          {stakeEth || '0'} test ETH comes back.
        </p>
        {error && (
          <p role="alert" className="mt-4 rounded-lg bg-paper p-3 font-medium text-flag">
            {error}
          </p>
        )}
        <button className="btn-main mt-6 w-full" disabled={busy}>
          {busy ? 'Saving…' : 'Next: invite judges'}
        </button>
      </aside>
    </form>
  );
}
