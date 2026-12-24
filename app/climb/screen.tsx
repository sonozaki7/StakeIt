'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Stake, STATE_WORDS } from '@/components/stakes';
import { storedIds } from '@/lib/owner-storage';
import { fetchPromise, judgeAccount, loadJudgeKey } from '@/lib/promise/client';
import { badgesOf, bestSet, climbOf, streak, votesWaiting, type Climb } from '@/lib/promise/climb';
import { headline, stakeStates } from '@/lib/promise/status';
import { periodName, plural } from '@/lib/promise/terms';
import type { PromiseView } from '@/lib/promise/types';
import { EXERCISE_NAMES, EXERCISES } from '@/lib/reps/words';

interface Judged {
  promise: PromiseView;
  address: string;
}

const newestFirst = (a: PromiseView, b: PromiseView): number => (b.chain?.startedAt ?? Infinity) - (a.chain?.startedAt ?? Infinity);

/** Promises that are gone are left out, but a broken connection is an error. */
async function load(ids: string[]): Promise<PromiseView[]> {
  const results = await Promise.all(
    ids.map((id) =>
      fetchPromise(id).catch((cause: Error) => {
        if (/not found/i.test(cause.message)) return null;
        throw cause;
      })
    )
  );
  return results.filter((promise) => promise !== null);
}

export function ClimbScreen(): React.ReactElement {
  const [mine, setMine] = useState<PromiseView[] | null>(null);
  const [judged, setJudged] = useState<Judged[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([load(storedIds('owner')), load(storedIds('judge'))])
      .then(([own, others]) => {
        setJudged(
          others.flatMap((promise) => {
            if (own.some(({ id }) => id === promise.id)) return []; // Judging yourself is not a favour to a friend.
            const key = loadJudgeKey(promise.id);
            return key ? [{ promise, address: judgeAccount(key).address }] : [];
          })
        );
        setMine(own.sort(newestFirst));
      })
      .catch((cause: Error) => setError(cause.message));
  }, []);

  if (!mine) return <p className="py-20 text-xl">{error || 'Loading…'}</p>;

  const climb = climbOf(mine);
  const badges = badgesOf(mine, judged);
  const records = EXERCISE_NAMES.map((name) => ({ name, best: bestSet(mine, name) })).filter(({ best }) => best > 0);
  const waiting = judged
    .map(({ promise, address }) => ({ promise, votes: votesWaiting(promise, address) }))
    .sort((a, b) => b.votes - a.votes || newestFirst(a.promise, b.promise));

  return (
    <div className="pt-6 sm:pt-10">
      <h1 className="text-7xl font-extrabold leading-none tracking-tighter sm:text-9xl">
        {climb.metres.toLocaleString('en')} <span className="text-4xl tracking-tight sm:text-6xl">m</span>
      </h1>
      <p className="mt-4 max-w-xl text-xl leading-relaxed">
        {climb.metres === 0
          ? 'Your climb starts with the first week or day you keep.'
          : `That is ${plural(climb.flags, 'flag')} so far.`}{' '}
        {climb.next && `${(climb.next.metres - climb.metres).toLocaleString('en')} m to the height of ${climb.next.name}.`}
      </p>
      <Mountain climb={climb} />
      <p className="mt-3 text-soft">
        Every day of a kept promise is worth 10 m, so a kept week is 70 m and a full year almost Mount Fuji. A missed week adds
        nothing, and takes nothing away. Practice rounds count for nothing here, badges included.
      </p>

      <div className="mt-14 grid gap-14 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-14">
          <section>
            <h2 className="text-3xl font-bold tracking-tight">My promises</h2>
            {mine.length === 0 && (
              <p className="mt-4 text-lg">
                Nothing yet in this browser.{' '}
                <Link href="/new" className="underline">
                  Make a promise
                </Link>
              </p>
            )}
            <ul className="mt-5 divide-y-2 divide-ink/10">
              {mine.map((promise) => (
                <li key={promise.id} className="py-4">
                  <Link href={`/p/${promise.id}`} className="block break-words text-xl font-bold hover:underline">
                    {promise.title}
                  </Link>
                  <p className="mt-1 text-soft">{headline(promise)}</p>
                  <Row promise={promise} />
                </li>
              ))}
            </ul>
          </section>

          {waiting.length > 0 && (
            <section>
              <h2 className="text-3xl font-bold tracking-tight">Friends I judge</h2>
              <ul className="mt-5 divide-y-2 divide-ink/10">
                {waiting.map(({ promise, votes }) => (
                  <li key={promise.id} className="flex items-center justify-between gap-4 py-4">
                    <div className="min-w-0">
                      <Link href={`/p/${promise.id}`} className="block break-words text-xl font-bold hover:underline">
                        {promise.ownerName}: {promise.title}
                      </Link>
                      <p className="mt-1 text-soft">{headline(promise)}</p>
                    </div>
                    {votes > 0 && (
                      <Link href={`/p/${promise.id}`} className="btn-main shrink-0">
                        Vote
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="space-y-10">
          {records.length > 0 && (
            <section>
              <h2 className="text-xl font-bold">Best set</h2>
              {records.map(({ name, best }) => (
                <p key={name} className="mt-2">
                  <span className="text-5xl font-extrabold tracking-tight">{best}</span> {EXERCISES[name].many}
                </p>
              ))}
            </section>
          )}
          <section>
            <h2 className="text-xl font-bold">
              Badges, {badges.filter((badge) => badge.earned).length} of {badges.length}
            </h2>
            <ul className="mt-4 space-y-4">
              {badges.map((badge) => (
                <li key={badge.name} className="flex gap-3">
                  <Stake state={badge.earned ? 'kept' : 'ahead'} className="h-10 w-7 shrink-0" />
                  <div className={badge.earned ? '' : 'text-soft'}>
                    <p className="font-bold">
                      {badge.name}
                      {badge.earned && <span className="sr-only"> (earned)</span>}
                    </p>
                    <p className="text-sm">{badge.how}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
          <p className="text-sm text-soft">
            This is only for fun. It has nothing to do with any stake. It is worked out in this browser, from the promises it
            knows, and nobody else sees it.
          </p>
        </aside>
      </div>
    </div>
  );
}

/** The flags of one promise, and how many went up in a row. */
function Row({ promise }: { promise: PromiseView }): React.ReactElement {
  const states = stakeStates(promise);
  const unit = periodName(promise.periodSeconds);
  const { now, best } = streak(states);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
      <ol className="flex flex-wrap gap-1">
        {states.map((state, i) => (
          <li key={i}>
            <span className="sr-only">
              {unit} {i + 1}: {STATE_WORDS[state]}
            </span>
            <Stake state={state} className="h-9 w-6" />
          </li>
        ))}
      </ol>
      {best >= 2 && (
        <p className="font-semibold">
          {now === best ? `${now} in a row` : `${best} in a row at best${now >= 2 ? `, ${now} now` : ''}`}
        </p>
      )}
    </div>
  );
}

/** The slope from the last place passed to the next one, with the flag where you are now. */
function Mountain({ climb }: { climb: Climb }): React.ReactElement {
  const from = climb.passed?.metres ?? 0;
  const to = climb.next?.metres ?? climb.metres;
  const share = to > from ? (climb.metres - from) / (to - from) : 1;
  const x = 40 + share * 700;
  const y = 250 - 200 * share ** 1.6;
  const label = climb.next ? `${climb.metres} of ${to} metres` : `${climb.metres} metres, higher than ${climb.passed?.name}`;
  const slope = Array.from({ length: 41 }, (_, i) => `${40 + (i / 40) * 700} ${250 - 200 * (i / 40) ** 1.6}`).join(' L');
  return (
    <svg viewBox="0 -30 800 300" className="mt-8 w-full" role="img" aria-label={label}>
      <path d={`M0 270 L0 250 L${slope} L770 105 L800 150 L800 270 Z`} fill="#F6D86B" />
      <path d={`M0 250 L${slope}`} fill="none" stroke="#231F20" strokeWidth="5" strokeLinecap="round" opacity="0.2" />
      <g transform={`translate(${x} ${y})`}>
        <path d="M0 4 L10 -72" stroke="#231F20" strokeWidth="7" strokeLinecap="round" />
        <path className="flag-wave" d="M12 -72 L46 -54 L9 -40 Z" fill="#BF4128" />
      </g>
    </svg>
  );
}
