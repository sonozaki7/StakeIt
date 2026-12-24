import Link from 'next/link';
import { Shell } from '@/components/shell';
import { StakeRow } from '@/components/stakes';

const STEPS = [
  ['Make the promise', 'Say what you will do, for how long, and how many slips you allow yourself.'],
  ['Pick your judges', 'Send friends a link. They need no wallet and no money, only an honest opinion.'],
  ['Lock the stake', 'A smart contract holds it. You cannot take it out early, and neither can we.'],
  ['Keep your word', 'Your friends vote after every week. Keep enough of them and all of it comes back.'],
];

const RULES = [
  ['Nobody wins when you fail', 'There is no pot, there are no odds and there is no fee. Nobody can put money against you.'],
  ['You choose what failing costs', 'Send the stake to an address you pick, burn it, or lock it away from yourself for months.'],
  ['Silence never costs you', 'If your friends forget to vote, the whole stake comes back to you after an extra 30 days.'],
  ['Your stake does not need us', 'If this website disappears before your friends decide, anyone can still send the stake back to you.'],
];

export default function HomePage(): React.ReactElement {
  return (
    <Shell>
      <section className="pb-20 pt-8 sm:pt-16">
        <h1 className="max-w-4xl text-5xl font-extrabold leading-[0.98] tracking-tighter sm:text-7xl lg:text-8xl">
          Nobody notices when you break a promise to yourself.
        </h1>
        <p className="mt-8 max-w-xl text-xl leading-relaxed">
          So put something real behind it. Lock a stake, let your friends be the judge, and get all of it back when you
          keep your word.
        </p>
        <Link href="/new" className="btn-main mt-8 px-8 text-lg">
          Make a promise
        </Link>
        <div className="mt-16">
          <StakeRow unit="Week" states={['kept', 'kept', 'missed', 'kept', 'kept', 'now', 'ahead', 'ahead']} />
          <p className="mt-3 text-soft">One stake for every week. The flag goes up when your friends say you kept it.</p>
        </div>
      </section>

      <section className="-mx-5 bg-straw px-5 py-16 sm:rounded-3xl sm:px-12">
        <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">How it works</h2>
        <ol className="mt-8 grid gap-x-12 gap-y-8 sm:grid-cols-2">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="flex gap-4">
              <span className="text-3xl font-extrabold tabular-nums text-flag">{i + 1}</span>
              <div>
                <h3 className="text-xl font-bold">{title}</h3>
                <p className="mt-1 leading-relaxed">{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid items-center gap-x-12 gap-y-8 pt-20 sm:grid-cols-[auto_1fr]">
        <p aria-hidden="true" className="text-[9rem] font-extrabold leading-[0.8] tracking-tighter text-flag sm:text-[13rem]">
          32
        </p>
        <div>
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Your phone counts, so you can sweat.</h2>
          <p className="mt-4 max-w-lg text-lg leading-relaxed">
            Promise squats or pull-ups, lean your phone against something and start. The camera counts out loud, and half ones
            do not count. The video stays on your phone unless you choose to show it.
          </p>
          <a href="/count" className="btn-quiet mt-6">
            Try the counter
          </a>
          <p className="mt-6 max-w-lg leading-relaxed">
            Promising to code? Your friends see your public work straight from GitHub.
          </p>
        </div>
      </section>

      <section className="pt-20">
        <h2 className="max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">
          It comes down to what you do.
        </h2>
        <dl className="mt-10 grid gap-x-12 gap-y-8 sm:grid-cols-2">
          {RULES.map(([title, text]) => (
            <div key={title} className="border-t-2 border-ink pt-4">
              <dt className="text-xl font-bold">{title}</dt>
              <dd className="mt-1 leading-relaxed">{text}</dd>
            </div>
          ))}
        </dl>
      </section>
    </Shell>
  );
}
