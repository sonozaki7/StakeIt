# Contributing

Bug reports, fixes and ideas are welcome. For a large change, open an issue first so we can agree on the approach.

## Set up

You need Node 22, npm, Docker, the [Supabase CLI](https://supabase.com/docs/guides/cli) and
[Foundry](https://getfoundry.sh). No accounts.

```bash
npm ci
npm run demo   # a chain, the contract, a database and the app, with live reload
```

## Before you open a pull request

```bash
npm run typecheck
npm run lint
npm test
npm run test:db      # access rules, checked inside the database
npm run test:access  # the same rules, attacked over HTTP
npm run test:contracts
npm run test:e2e        # real browsers, while npm run demo is running
```

CI runs the same checks. After changing the contract, run `npm run abi` and commit the result.

## Rules that matter here

- **Nobody may profit when someone fails.** No fees on failure, no pots, no payouts to voters.
- **New tables start closed.** Turn row level security on, and give `anon` and `authenticated` nothing. A test fails if
  you forget.
- **Nobody gets a key to the stakes.** No owner, admin, pause or upgrade in the contract.
- **Test networks only.** Changes that add a main network will not be merged before an audit.
- **Check who is asking.** A route must never trust an identity that the caller typed in.
- **Change the database with a new file** in `supabase/migrations`. Don't edit old ones.
- **Never commit keys,** including test keys.

By contributing you agree that your work is released under the [MIT License](LICENSE).
