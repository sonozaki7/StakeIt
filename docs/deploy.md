# Run StakeIt on a test network

This puts StakeIt on [Base Sepolia](https://docs.base.org), a public test network where the coins have no value. The code
refuses to run on any main network. The contract is not audited, so please leave that check in.

You need a host for a Next.js app, a [Supabase](https://supabase.com) project, and two new wallets that hold only test
coins. **Never reuse a wallet that holds anything real.** Get test ETH from one of the
[Base Sepolia faucets](https://docs.base.org/base-chain/network-information/network-faucets).

## 1. Deploy the contract

```bash
npm ci
cast wallet import stakeit-deployer --interactive   # asks for the key and stores it encrypted, outside the repo
cd contracts
forge script script/Deploy.s.sol --rpc-url https://sepolia.base.org --account stakeit-deployer --broadcast
```

Note the address it prints. The deployer gets no special rights: the contract has no owner.

To check it, play one kept and one broken promise with one-minute rounds. It takes about three minutes and uses a tiny
amount of test ETH:

```bash
cd .. && CHECK_PRIVATE_KEY=0x… STAKEIT_ADDRESS=0x… RPC_URL=https://sepolia.base.org node scripts/check-network.mjs
```

## 2. Create the database

```bash
supabase link --project-ref your-project
supabase db push
```

## 3. Set the environment

[`.env.example`](../.env.example) explains every variable. For the test network you need:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_BASE_URL` | The https address of your app |
| `NEXT_PUBLIC_CHAIN_ID` | `84532` |
| `NEXT_PUBLIC_STAKEIT_ADDRESS` | The address from step 1 |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | From your Supabase project |
| `RELAYER_PRIVATE_KEY` | The second test wallet. It pays to deliver votes and has no special rights |
| `CRON_SECRET` | A long random value |

Leave `NEXT_PUBLIC_DEMO` empty.

## 4. Run the worker

Call this at least every 10 minutes from any scheduler. It asks for votes, delivers them and triggers payouts:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://your-app.example/api/worker
```

In the last 15 minutes of voting, votes go to the contract at once instead of waiting for the worker.

If a Telegram message fails, the worker tries it again: an invitation or a result for a day, and a question until the next
round ends.

If it stops, no stake is lost. The promise page shows buttons to deliver votes and trigger the payout from any wallet.

## 5. Connect a Telegram bot (optional)

1. Get a token from [@BotFather](https://t.me/BotFather) and set `TELEGRAM_BOT_TOKEN`.
2. Set `TELEGRAM_WEBHOOK_SECRET` to a long random value, for example from `openssl rand -hex 32`.
3. Tell Telegram where your app is:

```bash
curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  -d "url=$NEXT_PUBLIC_BASE_URL/api/telegram/webhook" \
  -d "secret_token=$TELEGRAM_WEBHOOK_SECRET"
```

Add the bot to a group and send `/promise`.

## Before you invite other people

Add rate limiting at your host, and read [SECURITY.md](../SECURITY.md). Rules on stakes, custody and crypto differ between
countries, so check the ones that apply to you.
