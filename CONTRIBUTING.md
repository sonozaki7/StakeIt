# Contributing

Bug reports, fixes and ideas are welcome. For a large change, open an issue first so we can agree on the approach.

## Set up

You need Node 22, npm, Docker and the [Supabase CLI](https://supabase.com/docs/guides/cli).

```bash
npm ci
npm run db:start   # local database, no account needed
npm run dev
```

## Before you open a pull request

```bash
npm run typecheck
npm run lint
npm test
npm run test:db      # access rules, checked inside the database
npm run test:access  # the same rules, attacked over HTTP
npm run test:contracts  # needs Foundry: https://getfoundry.sh
```

CI runs the same checks.

## Rules that matter here

- **Nobody may profit when someone fails.** No fees on failure, no pots, no payouts to voters.
- **New tables start closed.** Turn row level security on, and give `anon` and `authenticated` nothing. A test fails if
  you forget.
- **Check who is asking.** A route must never trust an identity that the caller typed in.
- **Change the database with a new file** in `supabase/migrations`. Don't edit old ones.
- **Never commit keys,** including test keys.

By contributing you agree that your work is released under the [MIT License](LICENSE).
