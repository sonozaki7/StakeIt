'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { formatEther, type Address, type Hex } from 'viem';
import { GithubAccount, GithubPeriod, useGithubWork } from '@/components/github';
import { StakeRow, Stake } from '@/components/stakes';
import {
  api,
  cleanPhoto,
  fetchPromise,
  importJudgeKeyFromLink,
  judgeAccount,
  loadJudgeKey,
  privateVotingLink,
} from '@/lib/promise/client';
import { explorerTx, IS_DEMO, MAX_FRIENDS } from '@/lib/promise/config';
import { recordSets, streak } from '@/lib/promise/climb';
import { currentPeriod, failureText, headline, repsIn, stakeStates, timeLeft } from '@/lib/promise/status';
import { finishedPeriods, periodName, plural, toContractTerms } from '@/lib/promise/terms';
import type { PromiseView } from '@/lib/promise/types';
import { voteTypedData } from '@/lib/promise/votes';
import { EXERCISES, repsText, secondsText } from '@/lib/reps/words';
import { connectWallet, deliverVotes, explainError, lockStake, settle } from '@/lib/promise/wallet';

const REFRESH_MS = IS_DEMO ? 1_500 : 12_000;
const pendingTx = (id: string): string => `stakeit:tx:${id}`;

/** Runs one action at a time and keeps its error for the screen. */
function useAction(refresh: () => Promise<void>): {
  busy: string;
  error: string;
  run: (name: string, action: () => Promise<unknown>) => Promise<void>;
} {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const run = useCallback(
    async (name: string, action: () => Promise<unknown>): Promise<void> => {
      setBusy(name);
      setError('');
      try {
        await action();
        await refresh();
      } catch (cause) {
        setError(explainError(cause));
      } finally {
        setBusy('');
      }
    },
    [refresh]
  );
  return { busy, error, run };
}

function CopyButton({ text, children }: { text: string; children: string }): React.ReactElement {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn-quiet shrink-0 whitespace-nowrap"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2_000);
      }}
    >
      {copied ? 'Copied' : children}
    </button>
  );
}

export function PromiseScreen({ id }: { id: string }): React.ReactElement {
  const [promise, setPromise] = useState<PromiseView | null>(null);
  const [loadError, setLoadError] = useState('');
  const [judgeKey, setJudgeKey] = useState<Hex | null>(null);
  const linking = useRef(false);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setPromise(await fetchPromise(id));
      setLoadError('');
    } catch (cause) {
      setLoadError((cause as Error).message);
    }
  }, [id]);
  const { busy, error, run } = useAction(refresh);

  useEffect(() => {
    setJudgeKey(importJudgeKeyFromLink(id) ?? loadJudgeKey(id));
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [id, refresh]);

  const linkStake = useCallback(
    async (tx: Hex): Promise<void> => {
      await api(`/api/promises/${id}/lock`, { method: 'POST', ownerOf: id, body: JSON.stringify({ tx }) });
      window.localStorage.removeItem(pendingTx(id));
    },
    [id]
  );

  // If the page was closed right after the stake was sent, finish the job now.
  useEffect(() => {
    if (!promise?.owner || promise.commitmentId || busy || linking.current) return;
    const tx = window.localStorage.getItem(pendingTx(id)) as Hex | null;
    if (!tx) return;
    linking.current = true;
    linkStake(tx)
      .then(refresh, () => undefined)
      .finally(() => {
        linking.current = false;
      });
  }, [promise, busy, id, linkStake, refresh]);

  if (!promise) return <p className="py-20 text-xl">{loadError || 'Loading…'}</p>;

  const judge = judgeKey ? judgeAccount(judgeKey) : null;
  const isJudge = !!judge && promise.friends.some((friend) => friend.address.toLowerCase() === judge.address.toLowerCase());
  const unit = periodName(promise.periodSeconds);
  const amount = `${formatEther(BigInt(promise.stakeWei))} test ETH`;
  const states = stakeStates(promise);
  const row = streak(states);

  const lock = (): Promise<void> =>
    run('lock', async () => {
      // Read the judges again, in case somebody joined a second ago.
      const fresh = await fetchPromise(id);
      setPromise(fresh);
      if (fresh.friends.length !== promise.friends.length) throw new Error('The judges just changed. Check them and try again.');
      const wallet = await connectWallet();
      const tx = await lockStake(
        wallet,
        toContractTerms(fresh, wallet.account.address),
        fresh.friends.map((friend) => friend.address),
        BigInt(fresh.stakeWei),
        (hash) => window.localStorage.setItem(pendingTx(id), hash)
      );
      await linkStake(tx);
    });

  return (
    <div className="pt-6 sm:pt-10">
      <p className="text-lg">{promise.ownerName} promises to</p>
      <h1 className="mt-1 max-w-4xl break-words text-4xl font-extrabold leading-[1.02] tracking-tight sm:text-6xl">
        {promise.title}
      </h1>
      <p className="mt-5 text-lg font-medium" aria-live="polite">
        {promise.chain ? headline(promise) : `For ${plural(promise.periods, unit)}, with ${amount} behind it.`}
      </p>

      <div className="mt-8">
        <StakeRow unit={unit} states={states} notes={states.map((_, i) => String(i + 1))} />
        {row.now >= 2 && (
          <p className="mt-3 text-lg font-semibold">
            {row.now} {unit}s in a row{row.now === row.best && states.some((state) => state === 'now' || state === 'ahead') ? '. Keep going.' : '.'}
          </p>
        )}
      </div>

      <GithubAccount promise={promise} />

      {(error || loadError) && (
        <p role="alert" className="mt-6 rounded-xl border-2 border-flag bg-white p-4 font-medium text-flag">
          {error || loadError}
        </p>
      )}

      <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-10">
          {!promise.chain &&
            (promise.owner ? (
              <InviteAndLock promise={promise} amount={amount} busy={busy} run={run} onLock={lock} />
            ) : (
              <p className="text-lg">
                {isJudge
                  ? `You are a judge. Come back here when ${promise.ownerName} has locked the stake.`
                  : `${promise.ownerName} has not locked the stake yet.`}
              </p>
            ))}
          {promise.chain && <Periods promise={promise} judgeKey={isJudge ? judgeKey : null} busy={busy} run={run} />}
        </div>

        <aside className="space-y-6">
          <Facts promise={promise} amount={amount} unit={unit} />
          {isJudge && judgeKey && (
            <div className="rounded-2xl border-2 border-ink p-5">
              <h2 className="font-bold">You are a judge</h2>
              <p className="mt-1 text-sm">To vote from another device, save this link. Whoever has it can vote as you.</p>
              <div className="mt-3">
                <CopyButton text={privateVotingLink(id, judgeKey)}>Copy my private link</CopyButton>
              </div>
            </div>
          )}
          <DoItYourself promise={promise} busy={busy} run={run} />
          {IS_DEMO && promise.chain && !promise.chain.settled && <DemoClock promise={promise} busy={busy} run={run} />}
        </aside>
      </div>
    </div>
  );
}

type Run = (name: string, action: () => Promise<unknown>) => Promise<void>;

function InviteAndLock({
  promise,
  amount,
  busy,
  run,
  onLock,
}: {
  promise: PromiseView;
  amount: string;
  busy: string;
  run: Run;
  onLock: () => Promise<void>;
}): React.ReactElement {
  const link = `${window.location.origin}/join/${promise.id}?code=${promise.owner?.inviteCode}`;
  const count = promise.friends.length;

  const remove = (address: Address): Promise<void> =>
    run('remove', () =>
      api(`/api/promises/${promise.id}/friends`, {
        method: 'DELETE',
        ownerOf: promise.id,
        body: JSON.stringify({ address }),
      })
    );

  return (
    <>
      <section>
        <h2 className="text-2xl font-bold">1. Invite your judges</h2>
        <p className="mt-2">
          Pick friends who will tell you the truth. Three is a good number, and you can have up to {MAX_FRIENDS}.
        </p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input aria-label="Invite link" className="field text-base" readOnly value={link} onFocus={(e) => e.target.select()} />
          <CopyButton text={link}>Copy link</CopyButton>
        </div>
        <ul className="mt-5 divide-y-2 divide-ink/10">
          {promise.friends.map((friend) => (
            <li key={friend.address} className="flex items-center justify-between py-3">
              <span className="text-lg font-semibold">{friend.name}</span>
              <button
                type="button"
                className="min-h-11 px-2 underline disabled:opacity-40"
                disabled={!!busy}
                onClick={() => void remove(friend.address)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        {count === 0 && <p className="mt-4 text-soft">Nobody has joined yet. This page updates by itself.</p>}
      </section>

      <section className="rounded-2xl bg-straw p-6">
        <h2 className="text-2xl font-bold">2. Lock the stake</h2>
        <p className="mt-2">
          {amount} leaves your wallet and goes into the contract. You cannot cancel, change the judges or take it back early.
          If you break the promise, {failureText(promise)}.
        </p>
        <button className="btn-main mt-5" disabled={count === 0 || !!busy} onClick={() => void onLock()}>
          {busy === 'lock' ? 'Locking…' : `Lock ${amount}`}
        </button>
        {count === 0 && <p className="mt-3 text-sm">You need at least one judge first.</p>}
        {IS_DEMO && <p className="mt-3 text-sm">The demo uses a built-in test wallet, so nothing will pop up.</p>}
      </section>
    </>
  );
}

function Periods({
  promise,
  judgeKey,
  busy,
  run,
}: {
  promise: PromiseView;
  judgeKey: Hex | null;
  busy: string;
  run: Run;
}): React.ReactElement | null {
  const { chain } = promise;
  const work = useGithubWork(promise);
  if (!chain) return null;

  const unit = periodName(promise.periodSeconds);
  const states = stakeStates(promise);
  const finished = finishedPeriods(chain.now, chain.startedAt, promise.periodSeconds, promise.periods);
  const shown = Math.min(finished + 1, promise.periods);
  const votingOpen = !chain.settled && (chain.now < chain.votingEndsAt || chain.outcome === 'undecided');
  const canAddProof = !!promise.owner && chain.now < chain.votingEndsAt;
  const proofPeriod = currentPeriod(promise);
  const records = recordSets(promise);
  const judge = judgeKey && judgeAccount(judgeKey);

  const vote = (period: number, kept: boolean): Promise<void> =>
    run(`vote-${period}`, async () => {
      if (!judge) return;
      // Always newer than the last vote, even if this device's clock is behind.
      const last = promise.votes.find((v) => v.period === period && v.address.toLowerCase() === judge.address.toLowerCase());
      const revision = Math.max(Date.now(), Number(last?.revision ?? 0) + 1);
      const signature = await judge.signTypedData(
        voteTypedData({
          commitmentId: BigInt(promise.commitmentId as string),
          period,
          kept,
          revision: BigInt(revision),
        })
      );
      // Shortly before voting closes, the answer says whether the vote reached the contract. If not, send it again.
      for (let attempt = 0; attempt < 3; attempt++) {
        const { delivered } = await api<{ delivered?: boolean }>(`/api/promises/${promise.id}/votes`, {
          method: 'POST',
          body: JSON.stringify({ address: judge.address, period, kept, revision, signature }),
        });
        if (delivered !== false) return;
      }
      throw new Error('Your vote is saved, but it has not reached the contract yet. If voting closes soon, use “Send votes” on this page.');
    });

  return (
    <ol className="space-y-8">
      {Array.from({ length: shown }, (_, i) => shown - 1 - i).map((period) => {
        const over = period < finished;
        const votes = promise.votes.filter((v) => v.period === period);
        const mine = judge && votes.find((v) => v.address.toLowerCase() === judge.address.toLowerCase());
        const proof = promise.evidence.filter((e) => e.period === period);
        const waiting = promise.friends.filter((f) => !votes.some((v) => v.address.toLowerCase() === f.address.toLowerCase()));

        return (
          <li key={period} className="border-t-2 border-ink pt-5">
            <div className="flex items-center gap-3">
              <Stake state={states[period]} className="h-12 w-8 shrink-0" />
              <h2 className="text-2xl font-bold capitalize">
                {unit} {period + 1}
              </h2>
            </div>

            <RepsTotal promise={promise} period={period} judging={!!judge} />
            <GithubPeriod promise={promise} period={period} work={work} judging={!!judge} />
            {proof.map((item) => (
              <figure key={item.id} className="mt-4">
                {item.set && promise.exercise && (
                  <p className="text-lg">
                    <b>{repsText(item.set.reps, promise.exercise)}</b> in {secondsText(item.set.seconds)}
                    {records.has(item.id) && (
                      <span className="ml-3 rounded-full bg-straw px-3 py-1 text-base font-semibold">New best in this promise</span>
                    )}
                  </p>
                )}
                {item.set?.clipUrl && (
                  <video
                    src={item.set.clipUrl}
                    controls
                    playsInline
                    muted
                    preload="metadata"
                    className="mt-2 max-h-96 rounded-xl border-2 border-ink"
                  />
                )}
                {item.photoUrl && (
                  // The link is signed and expires, so the image optimizer cannot cache it.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.photoUrl} alt="" className="max-h-96 rounded-xl border-2 border-ink" />
                )}
                {item.note && (
                  <figcaption className="mt-2 whitespace-pre-wrap break-words text-lg">{item.note}</figcaption>
                )}
              </figure>
            ))}
            {proof.length === 0 && !promise.github && (
              <p className="mt-3 text-soft">
                {over ? `${promise.ownerName} did not show anything for this ${unit}.` : 'Nothing to show yet.'}
              </p>
            )}

            {canAddProof && period === proofPeriod && <ProofForm promise={promise} busy={busy} run={run} />}

            {over && (
              <p className="mt-4">
                {votes.map((v) => (
                  <span key={v.address} className="mr-4 inline-block">
                    <b>{promise.friends.find((f) => f.address.toLowerCase() === v.address.toLowerCase())?.name}</b> says{' '}
                    {v.kept ? 'kept' : 'missed'}
                    {!v.delivered && <span className="text-soft"> (on its way to the contract)</span>}
                  </span>
                ))}
                {waiting.length > 0 && votingOpen && (
                  <span className="text-soft">Waiting for {waiting.map((f) => f.name).join(', ')}.</span>
                )}
              </p>
            )}

            {over && judge && votingOpen && (
              <fieldset className="mt-4 rounded-2xl bg-straw p-5" disabled={!!busy}>
                <legend className="sr-only">
                  Your vote for {unit} {period + 1}
                </legend>
                <p className="text-lg font-semibold">
                  {mine
                    ? `You said ${mine.kept ? 'kept' : 'missed'}. You can still change it.`
                    : `Did ${promise.ownerName} keep the promise in ${unit} ${period + 1}?`}
                </p>
                <div className="mt-3 flex flex-wrap gap-3">
                  {mine?.kept !== true && (
                    <button type="button" className="btn-main" onClick={() => void vote(period, true)}>
                      Yes, kept
                    </button>
                  )}
                  {mine?.kept !== false && (
                    <button type="button" className="btn-quiet hover:bg-paper" onClick={() => void vote(period, false)}>
                      No, missed
                    </button>
                  )}
                </div>
              </fieldset>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** How far the camera counted, next to what was promised. */
function RepsTotal({
  promise,
  period,
  judging,
}: {
  promise: PromiseView;
  period: number;
  judging: boolean;
}): React.ReactElement | null {
  const { exercise, repsTarget } = promise;
  const total = repsIn(promise, period);
  if (!exercise || !repsTarget || total === 0) return null;
  return (
    <div className="mt-4">
      <p className="text-4xl font-extrabold tracking-tight">
        {total} <span className="text-xl font-semibold tracking-normal">of {repsText(repsTarget, exercise)}</span>
      </p>
      <div className="mt-2 h-3 max-w-md overflow-hidden rounded-full bg-ink/10">
        <div className="h-full bg-flag" style={{ width: `${Math.min(100, (100 * total) / repsTarget)}%` }} />
      </div>
      <p className="mt-2 text-sm text-soft">
        Counted by the camera on {promise.ownerName}’s phone.
        {judging && ' A camera can be fooled, for example with an old video or another person. The vote is yours.'}
      </p>
    </div>
  );
}

function ProofForm({ promise, busy, run }: { promise: PromiseView; busy: string; run: Run }): React.ReactElement {
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const send = (event: React.FormEvent): void => {
    event.preventDefault();
    void run('proof', async () => {
      const form = new FormData();
      form.set('note', note);
      if (photo) form.set('photo', await cleanPhoto(photo), 'photo.jpg');
      await api(`/api/promises/${promise.id}/evidence`, { method: 'POST', ownerOf: promise.id, body: form });
      setNote('');
      setPhoto(null);
      if (file.current) file.current.value = '';
    });
  };

  return (
    <form onSubmit={send} className="mt-4 rounded-2xl border-2 border-ink bg-white p-5">
      {promise.exercise && (
        <div className="mb-5 border-b-2 border-ink/10 pb-5">
          {/* A full page load, so that the browser applies the rules for camera pages. */}
          <a className="btn-main w-full text-lg sm:w-auto" href={`/p/${promise.id}/count`}>
            Count my {EXERCISES[promise.exercise].many}
          </a>
          <p className="mt-3 text-sm">Your phone watches and counts out loud. The video stays on your phone unless you choose to show it.</p>
        </div>
      )}
      <label className="label" htmlFor="note">
        {promise.exercise || promise.github ? 'Or add something yourself' : 'Show your friends what you did'}
      </label>
      <textarea id="note" className="field" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <input
          ref={file}
          type="file"
          aria-label="Add a photo"
          accept="image/jpeg,image/png,image/webp"
          className="max-w-full text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-full file:border-2 file:border-solid file:border-ink file:bg-transparent file:px-4 file:font-semibold"
          onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
        />
        <button className="btn-main" disabled={!!busy || (!note.trim() && !photo)}>
          {busy === 'proof' ? 'Adding…' : 'Add proof'}
        </button>
      </div>
      <p className="mt-3 text-sm text-soft">Anyone with the link to this page can see it.</p>
    </form>
  );
}

function Facts({ promise, amount, unit }: { promise: PromiseView; amount: string; unit: string }): React.ReactElement {
  const tx = promise.lockTx && explorerTx(promise.lockTx);
  return (
    <dl className="space-y-4">
      <div>
        <dt className="text-sm text-soft">Stake</dt>
        <dd className="text-2xl font-bold">{amount}</dd>
        {tx && (
          <a className="text-sm underline" href={tx} target="_blank" rel="noreferrer">
            See it on the chain
          </a>
        )}
      </div>
      <div>
        <dt className="text-sm text-soft">To get it back</dt>
        <dd className="font-medium">
          Keep {promise.requiredKept} of {plural(promise.periods, unit)}
        </dd>
      </div>
      <div>
        <dt className="text-sm text-soft">If not</dt>
        <dd className="break-words font-medium first-letter:uppercase">{failureText(promise)}</dd>
      </div>
      <div>
        <dt className="text-sm text-soft">Judges</dt>
        <dd className="font-medium">{promise.friends.map((friend) => friend.name).join(', ') || 'Nobody yet'}</dd>
      </div>
    </dl>
  );
}

/** How many votes the contract does not have yet, but would still count. */
function lateVotes({ chain, votes }: PromiseView): number {
  if (!chain || chain.settled || (chain.now >= chain.votingEndsAt && chain.outcome !== 'undecided')) return 0;
  return votes.filter((vote) => !vote.delivered).length;
}

/** The contract lets any wallet deliver the votes or trigger the payout. */
function DoItYourself({ promise, busy, run }: { promise: PromiseView; busy: string; run: Run }): React.ReactElement | null {
  const { chain, commitmentId } = promise;
  if (!chain || !commitmentId || chain.settled) return null;
  const late = lateVotes(promise);
  const canDeliver = late > 0;
  const canSettle = chain.now >= chain.releaseTime;
  if (!canDeliver && !canSettle) return null;

  return (
    <div className="rounded-2xl border-2 border-ink p-5">
      <h2 className="font-bold">Do it yourself</h2>
      <p className="mt-1 text-sm">StakeIt does this for you. If it is slow, any wallet can, for a small network fee.</p>
      <div className="mt-3 flex flex-col gap-3">
        {canDeliver && (
          <button
            type="button"
            className="btn-quiet"
            disabled={!!busy}
            onClick={() => void run('deliver', async () => deliverVotes(await connectWallet(), promise))}
          >
            {busy === 'deliver' ? 'Sending…' : `Send ${plural(late, 'vote')}`}
          </button>
        )}
        {canSettle && (
          <button
            type="button"
            className="btn-quiet"
            disabled={!!busy}
            onClick={() =>
              void run('settle', async () => {
                const wallet = await connectWallet();
                // Paying out ends the voting, so votes that are still here go first, even one from a second ago.
                const fresh = await fetchPromise(promise.id);
                if (lateVotes(fresh) > 0) await deliverVotes(wallet, fresh);
                await settle(wallet, commitmentId);
              })
            }
          >
            {busy === 'settle' ? 'Paying out…' : 'Pay out the stake'}
          </button>
        )}
      </div>
    </div>
  );
}

function DemoClock({ promise, busy, run }: { promise: PromiseView; busy: string; run: Run }): React.ReactElement | null {
  const chain = promise.chain;
  if (!chain) return null;
  const finished = finishedPeriods(chain.now, chain.startedAt, promise.periodSeconds, promise.periods);
  const unit = periodName(promise.periodSeconds);
  const next =
    finished < promise.periods
      ? { label: `Skip to the end of ${unit} ${finished + 1}`, at: chain.startedAt + (finished + 1) * promise.periodSeconds }
      : chain.now < chain.votingEndsAt
        ? { label: 'Skip to the end of voting', at: chain.votingEndsAt }
        : { label: `Skip ${timeLeft(Math.max(0, chain.releaseTime - chain.now))}`, at: chain.releaseTime };

  return (
    <div className="rounded-2xl bg-ink p-5 text-paper">
      <h2 className="font-bold">Demo clock</h2>
      <p className="mt-1 text-sm">Only on your own computer. It moves the time of the demo chain.</p>
      <button
        type="button"
        className="btn mt-3 border-paper hover:bg-paper hover:text-ink"
        disabled={!!busy}
        onClick={() =>
          void run('clock', () =>
            api('/api/demo/clock', {
              method: 'POST',
              body: JSON.stringify({ seconds: Math.max(0, next.at - chain.now) + 1 }),
            })
          )
        }
      >
        {busy === 'clock' ? 'Moving…' : next.label}
      </button>
    </div>
  );
}
