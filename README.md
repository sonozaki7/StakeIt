# StakeIt

[![CI](https://github.com/sonozaki7/StakeIt/actions/workflows/ci.yml/badge.svg)](https://github.com/sonozaki7/StakeIt/actions/workflows/ci.yml)
[![MIT licence](https://img.shields.io/badge/licence-MIT-F6D86B)](LICENSE)

**Put something real behind the promises you make to yourself.**

A promise to yourself is the easiest one to break, because nobody notices. With StakeIt you lock a stake behind it and
let your friends be the judge. Keep your word and all of it comes back. Break it, and it goes where you decided at the
start.

[![A 34-second film: lock a stake behind a promise, let friends judge, and get it back if you keep your word](docs/images/film.gif)](docs/images/film.mp4)

<sub>[Watch with sound](docs/images/film.mp4). Music: “Between Moments” by HoliznaCC0 (CC0).</sub>

> **Test networks only, and not audited.** The coins have no value. The app and the deploy script refuse to run anywhere
> else. Please don't change that to use real money.

## Try it in one command

You need [Node 22](https://nodejs.org), [Docker](https://docs.docker.com/get-docker/), the
[Supabase CLI](https://supabase.com/docs/guides/cli) and [Foundry](https://getfoundry.sh). No accounts, no keys, no
wallet.

```bash
git clone https://github.com/sonozaki7/StakeIt.git && cd StakeIt
npm ci
npm run demo
```

Open <http://localhost:3000>. The demo runs its own chain, contract and database on your computer. It starts in about a
minute, but the first time it also has to download the database images, which can take several minutes.

To play all the parts yourself, open the invite link in a private window. That window becomes your friend. The **demo
clock** on the promise page skips to the end of the week.

## How it works

1. **Make the promise.** What, how often, for how long, and how many slips you allow yourself.
2. **Pick your judges.** Send friends a link. They need no wallet and no coins.
3. **Lock the stake.** It goes into a smart contract.
4. **Keep your word.** Show what you did. Friends vote after every week.

![A promise in its second week: the first flag is up](docs/images/promise.png)

| Result | Where the stake goes |
| --- | --- |
| You kept enough weeks | All of it back to you |
| You missed too many | Where you chose at the start: burned, an address such as a charity, or locked away from you for months |
| Your friends never decided | All of it back to you, 30 days later |

<img src="docs/images/vote.png" alt="A judge's phone, asking whether the promise was kept" width="280">

### Your phone can count

Promise squats or pull-ups, lean your phone against something and start. The camera counts out loud, and half ones do not
count. The video stays on the phone. After the set you choose what your friends see: only the number, a few pictures, or a
short clip.

A camera can be fooled, for example with an old video. So a count is evidence for your friends and never decides about the
stake. [More about the counter](docs/camera.md), and how well it counts.

### GitHub can vouch for your code

Promise to push code on some days of every week. Every friend's browser asks GitHub directly which days had public work, so
nobody has to trust this website for it. It needs no key and no login.

Friends still decide, because a push can be empty. [More about proof](docs/proof.md), and which kinds come next.

### Kept weeks add up

Every kept week takes you 70 metres up: past the Eiffel Tower, later perhaps up Mount Fuji. **My climb** shows your height,
your streaks, your best sets and your badges. A missed week adds nothing, and it never takes height away.

It is only a game. No prize, no ranking, and nothing in it touches a stake.

### What keeps it honest

- **Nobody can take the stake out early.** Not you, not your friends, and not whoever runs the website. The contract has
  no owner, no fee, no pause and no upgrade.
- **Nobody wins when you fail.** There is no pot and there are no odds. Nobody can put money against you, and a judge
  cannot be the one who receives the stake.
- **Your stake does not depend on this website.** The contract can always pay it out in the end, even if the server, the
  bot or your friends disappear. Friends do need the site to vote. If it is gone before they decide, the stake goes back
  to you.

[How the contract works](docs/contract.md) covers every rule, what happens when things go wrong, and the limits. For
example, the contract cannot tell whether a friend is honest.

## Status

| Part | Today |
| --- | --- |
| Contract | Works on a local chain. Unit, fuzz and invariant tests. **Not audited** |
| Web app | Works from start to finish, tested in real browsers against the local chain |
| Rep counter | Squats and pull-ups, tested with real videos in desktop browsers. Not tried by people on many phones yet |
| Work on GitHub | Pushes, branches and pull requests in public repositories. Tested with a stand-in for GitHub, and the reading part with the real one |
| Telegram bot | `/promise`, invitations, and a question to the group after every week. Tested without real Telegram |
| Public test network (Base Sepolia) | Supported, but there is no public deployment yet |
| Real money | Not supported, on purpose |

The first prototype, with PromptPay stakes in Thai baht, WhatsApp and zkTLS, is still in the code. It is switched off and
not linked from anywhere.

## How it is built

Next.js 15 (App Router), TypeScript, Solidity with Foundry and OpenZeppelin, viem, Supabase (Postgres and Storage),
grammY, MediaPipe, Tailwind CSS and Zod.

```
app/            pages and API routes
contracts/      the stake contract and its tests
lib/promise/    reading the chain, votes, the worker, the bot
lib/reps/       the rep counter
lib/github.ts   public work on GitHub
supabase/       tables, access rules, and tests that run inside the database
tests/unit/     fast tests
tests/access/   attacks the database with the public key
tests/e2e/      whole promises in real browsers, and attacks on the API
```

**Votes.** A friend's browser makes a key and signs each vote with it ([EIP-712](https://eips.ethereum.org/EIPS/eip-712)).
The server only carries the signed votes to the contract and pays the network fee. It cannot change one, because the
contract checks every signature.

**Data.** The browser never talks to the database. Row level security is on for every table with no policies, and the
public roles have no privileges at all. A test fails if a new table is left open. If you ran a version from before
0.2, [run this migration](supabase/migrations/20261223000000_deny_public_access.sql) on your database: the old rules let
anyone with the public key change every row.

[SECURITY.md](SECURITY.md) has the known gaps. [docs/deploy.md](docs/deploy.md) explains how to run StakeIt on Base
Sepolia with a Telegram bot.

## Contributing

Bug reports and ideas are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). Released under the [MIT License](LICENSE).
