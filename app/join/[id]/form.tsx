'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, fetchPromise, judgeAccount, loadJudgeKey, newJudgeKey, saveJudgeKey } from '@/lib/promise/client';
import { periodName, plural } from '@/lib/promise/terms';
import type { PromiseView } from '@/lib/promise/types';
import { joinMessage } from '@/lib/promise/votes';

export function JoinForm({ id, code }: { id: string; code: string }): React.ReactElement {
  const router = useRouter();
  const [promise, setPromise] = useState<PromiseView | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchPromise(id).then(setPromise, (cause: Error) => setError(cause.message));
  }, [id]);

  async function join(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const key = loadJudgeKey(id) ?? newJudgeKey();
      // Save first: a judge who joined but lost the key could never vote.
      if (!saveJudgeKey(id, key)) throw new Error('This browser does not keep data. Open the link in a normal window.');
      const account = judgeAccount(key);
      const cleanName = name.trim();
      const signature = await account.signMessage({ message: joinMessage(id, cleanName) });
      await api(`/api/promises/${id}/friends`, {
        method: 'POST',
        body: JSON.stringify({ inviteCode: code, name: cleanName, address: account.address, signature }),
      });
      router.push(`/p/${id}`);
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  }

  if (!promise) return <p className="py-20 text-xl">{error || 'Loading…'}</p>;
  if (promise.chain) {
    return (
      <div className="py-16">
        <h1 className="text-4xl font-extrabold tracking-tight">This promise has already started</h1>
        <p className="mt-4 text-lg">New judges can no longer join.</p>
        <Link href={`/p/${id}`} className="btn-main mt-6">
          See how it is going
        </Link>
      </div>
    );
  }

  const unit = periodName(promise.periodSeconds);
  return (
    <div className="max-w-2xl py-8 sm:py-14">
      <p className="text-xl">{promise.ownerName} promises to</p>
      <h1 className="mt-2 text-4xl font-extrabold leading-tight tracking-tight sm:text-6xl">{promise.title}</h1>
      <p className="mt-6 text-xl leading-relaxed">
        They want you to be a judge. After every {unit}, for {plural(promise.periods, unit)}, you say whether they kept it.
      </p>
      <ul className="mt-6 space-y-2 text-lg">
        <li>You need no wallet and no money.</li>
        <li>You get nothing if they fail, and lose nothing either.</li>
        <li>Be honest. That is the favour they are asking for.</li>
      </ul>
      <form onSubmit={join} className="mt-10 rounded-2xl bg-straw p-6">
        <label className="label" htmlFor="name">
          Your name
        </label>
        <input
          id="name"
          className="field"
          required
          maxLength={40}
          autoComplete="given-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {error && (
          <p role="alert" className="mt-4 rounded-lg bg-paper p-3 font-medium text-flag">
            {error}
          </p>
        )}
        <button className="btn-main mt-5" disabled={busy || !name.trim()}>
          {busy ? 'Joining…' : 'I will be a judge'}
        </button>
        <p className="mt-4 text-sm">
          This browser keeps the key you vote with. Vote from here, or save your private voting link on the next page.
        </p>
      </form>
    </div>
  );
}
