# StakeIt

[![CI](https://github.com/sonozaki7/StakeIt/actions/workflows/ci.yml/badge.svg)](https://github.com/sonozaki7/StakeIt/actions/workflows/ci.yml)

**Put something real behind the promises you make to yourself.**

A promise to yourself is the easiest one to break, because nobody notices. With StakeIt you set a goal, put a stake
behind it, and let your friends decide each week whether you kept it.

> **Not ready for real money.** StakeIt is under development and has not been audited. Use test keys only.

## Status

| Part | Today |
| --- | --- |
| Database access rules | Done, with tests |
| Post progress with notes and photos on the web | Works |
| Telegram and WhatsApp messages, PromptPay in test mode | Written, and forged requests are blocked. Not tested end to end |
| Weekly vote by friends | Votes are counted, but nothing sends the weekly question yet |
| Return the stake when you succeed | **Not built** |
| Smart contract that holds the stake | [Written and tested](docs/contract.md), not audited, not connected to the app yet |
| Automatic checks with zkTLS | Switched off until they are safe |

### Where it is going

The next version moves the stake into a smart contract, on a test network first:

- **Nobody can take the stake out early.** Not you, not your friends, and not whoever runs the server.
- **Keep your promise and all of it comes back.** There is no fee.
- **Break it and the stake goes where you chose at the start.** That choice is locked.
- **Nobody profits when you fail.** There is no pot, there are no odds, and nobody can stake against you.

## Run it

You need Node 22, Docker and the [Supabase CLI](https://supabase.com/docs/guides/cli). No accounts.

```bash
git clone https://github.com/sonozaki7/StakeIt.git && cd StakeIt
npm ci
npm run db:start             # starts a local database and prints its keys
cp .env.example .env.local   # paste the service_role key into it
npm run dev
```

Open <http://localhost:3000>. Creating a goal also needs [Omise test keys](https://docs.omise.co/api-keys) for now.

<details>
<summary>Connect a Telegram bot</summary>

1. Get a token from [@BotFather](https://t.me/BotFather) and put it in `.env.local`.
2. Make up a long random `TELEGRAM_WEBHOOK_SECRET`, for example with `openssl rand -hex 32`.
3. Tell Telegram where your app is. It needs a public https address.

```bash
curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  -d "url=$NEXT_PUBLIC_BASE_URL/api/telegram/webhook" \
  -d "secret_token=$TELEGRAM_WEBHOOK_SECRET"
```

</details>

<details>
<summary>Connect Omise test payments</summary>

A goal starts only after Omise reports the payment, so it needs to reach your app at a public https address.

1. Put your **test** keys in `.env.local`.
2. In the Omise test dashboard, set the webhook to `https://your-address/api/payments/webhook`.
3. Create a goal, then mark its charge as successful in the dashboard.

</details>

## How it is built

Next.js 14 (App Router), TypeScript, Supabase (Postgres and Storage), grammY, Tailwind CSS and Zod.

```
app/                   pages and API routes
contracts/             the smart contract that holds a stake, and its tests
lib/                   database access, webhook checks, the bot
supabase/migrations/   tables and access rules
supabase/tests/        tests that run inside the database
tests/                 unit tests, and an attack on the database with the public key
```

### Who can touch the data

The browser never talks to the database. Only the server does, with the service role key, so the public API roles need no
access at all:

1. Row level security is on for every table, with **no policies**. Nothing matches, so nothing is allowed.
2. `anon` and `authenticated` also have **no table privileges**. A policy added by mistake would still open nothing.
3. Photos are in a private bucket. The server hands out links that expire after an hour.

The first version got this wrong: its policies were `for all using (true)` with no role, which let anyone with the public
key read and change every row.
[The migration that closes it](supabase/migrations/20261223000000_deny_public_access.sql) explains the mistake, and
[the tests](supabase/tests/access_test.sql) fail if any new table is left open. **If you set up a database before
version 0.2, run that migration on it.**

[SECURITY.md](SECURITY.md) covers webhooks, tokens, known gaps, and how to report a problem.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Released under the [MIT License](LICENSE).
