'use client';

import { useEffect, useState } from 'react';
import { accountCode, fetchWork, ownsAccount, workByDay, type GithubGoal, type WorkLog } from '@/lib/github';
import { plural } from '@/lib/promise/terms';
import type { PromiseView } from '@/lib/promise/types';

const AGAIN_MS = 5 * 60_000;
/** The clock of a demo chain can be ahead by weeks. */
const CLOCK_SLACK = 600;
const SHOWN = 5;

/** Asks GitHub now and every five minutes. */
function useGithub<T>(load: () => Promise<T>, key: string | null): { data: T | null; error: string } {
  const [state, setState] = useState<{ data: T | null; error: string }>({ data: null, error: '' });
  useEffect(() => {
    if (key === null) return;
    let gone = false;
    const run = (): void => {
      load().then(
        (data) => !gone && setState({ data, error: '' }),
        (cause: Error) => !gone && setState((before) => ({ ...before, error: cause.message }))
      );
    };
    run();
    const timer = setInterval(() => document.visibilityState === 'visible' && run(), AGAIN_MS);
    return () => {
      gone = true;
      clearInterval(timer);
    };
    // "key" stands for everything that "load" uses.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

export type GithubState = { data: WorkLog | null; error: string };

export function useGithubWork({ github, chain }: PromiseView): GithubState {
  const from = chain?.startedAt ?? 0;
  return useGithub(() => fetchWork((github as GithubGoal).name, from), github && chain ? `${github.name} ${from}` : null);
}

/** Whose account it is, and whether the owner has shown that. */
export function GithubAccount({ promise }: { promise: PromiseView }): React.ReactElement | null {
  const { github, goalHash, ownerName, owner } = promise;
  const { data: shown } = useGithub(() => ownsAccount((github as GithubGoal).name, goalHash), github && `${github.name} ${goalHash}`);
  if (!github) return null;
  return (
    <div className="mt-6 max-w-xl">
      <p className="text-lg">
        <a className="font-semibold underline" href={`https://github.com/${github.name}`} target="_blank" rel="noreferrer">
          {github.name} on GitHub
        </a>
        {shown === true && ` belongs to ${ownerName}. A gist on that account shows it.`}
        {shown === false && ` has not been shown to belong to ${ownerName} yet.`}
      </p>
      {owner && shown === false && (
        <p className="mt-2 break-words text-soft">
          To show that it is yours, make a{' '}
          <a className="underline" href="https://gist.github.com" target="_blank" rel="noreferrer">
            public gist
          </a>{' '}
          with this description, and keep it until the end: <code className="select-all font-mono text-ink">{accountCode(goalHash)}</code>
        </p>
      )}
    </div>
  );
}

/** The public work of one period, next to what was promised. */
export function GithubPeriod({
  promise,
  period,
  work: { data, error },
  judging,
}: {
  promise: PromiseView;
  period: number;
  work: GithubState;
  judging: boolean;
}): React.ReactElement | null {
  const { github, chain, periodSeconds } = promise;
  if (!github || !chain) return null;
  if (!data) return <p className="mt-3 text-soft">{error || 'Asking GitHub…'}</p>;

  const start = chain.startedAt + period * periodSeconds;
  const end = start + periodSeconds;
  if (end <= data.since) {
    return <p className="mt-3 text-soft">GitHub no longer shows this far back.</p>;
  }
  const days = workByDay(data.items, start, periodSeconds);
  const worked = days.filter((day) => day.length > 0).length;
  const items = days.flat().sort((a, b) => b.time - a.time);
  const line = (item: (typeof items)[number]): React.ReactElement => (
    <li key={`${item.time}${item.url}`}>
      {item.what}{' '}
      <a className="break-words font-medium underline" href={item.url} target="_blank" rel="noreferrer">
        {item.repo}
      </a>
      <span className="text-soft">
        ,{' '}
        {new Date(item.time * 1000).toLocaleString('en', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        })}
      </span>
    </li>
  );

  return (
    <div className="mt-4">
      <p className="text-4xl font-extrabold tracking-tight">
        {worked} <span className="text-xl font-semibold tracking-normal">of {plural(github.days, 'day')} with public work</span>
      </p>
      {days.length > 1 && (
        <ol className="mt-3 flex gap-1.5">
          {days.map((day, i) => (
            <li
              key={i}
              className={`grid h-9 w-9 place-items-center rounded-lg border-2 text-sm font-bold ${
                day.length ? 'border-flag bg-flag text-paper' : 'border-ink/20 text-soft'
              }`}
            >
              <span aria-hidden="true">{i + 1}</span>
              <span className="sr-only">
                Day {i + 1}: {day.length ? `active ${plural(day.length, 'time')}` : 'nothing'}
              </span>
            </li>
          ))}
        </ol>
      )}
      {items.length > 0 && <ul className="mt-4 space-y-1">{items.slice(0, SHOWN).map(line)}</ul>}
      {items.length > SHOWN && (
        <details className="mt-1">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">{items.length - SHOWN} more</summary>
          <ul className="space-y-1">{items.slice(SHOWN).map(line)}</ul>
        </details>
      )}
      <p className="mt-3 text-sm text-soft">
        Your browser got this from GitHub, not from us.
        {days.length > 1 &&
          ` Each day starts at ${new Date(start * 1000).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', hour12: false })}, like the promise.`}
        {judging && ' A push can be empty, or made by a program, so have a look at it. The vote is yours.'}
      </p>
      {start < data.since && (
        <p className="mt-2 text-sm font-medium">GitHub no longer shows all of it, so there may have been more.</p>
      )}
      {error && <p className="mt-2 text-sm font-medium">{error} This is what it said before.</p>}
      {Math.abs(chain.now - Date.now() / 1000) > CLOCK_SLACK && (
        <p className="mt-2 text-sm font-medium">The clock of this demo is not the real time, so new work does not show up here.</p>
      )}
    </div>
  );
}
