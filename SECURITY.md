# Security

StakeIt has not been audited. It runs on test networks only, where the coins have no value. Don't use it with real money.

## Report a problem

Please don't open a public issue. Use GitHub's private form instead: **Security → Report a vulnerability**, or
<https://github.com/sonozaki7/StakeIt/security/advisories/new>.

Tell us what an attacker could do, and the steps to repeat it. Only test against your own copy.

## How access works

- **Stakes:** the contract holds them and has no owner. [docs/contract.md](docs/contract.md) lists what nobody can do, and
  what the contract cannot prevent.
- **Votes:** each friend's browser makes its own key, and the contract checks every signature. The server never sees the
  key, so it can delay or lose a vote but not change or invent one. The promise page lets anyone deliver votes themselves.
- **The website's own code** is trusted. Whoever runs a copy could serve a changed page that steals judges' keys, or that
  changes the terms you are about to lock. Once a stake is locked, it can only go back to its owner or to the destination in
  the contract.
- **The relayer** pays network fees. Whoever steals its key gets its test coins and nothing else.
- **Database:** only the server can reach it, with the Supabase service role key. The public roles have no policies and
  no table privileges. [`supabase/tests/access_test.sql`](supabase/tests/access_test.sql) checks this for every table,
  and [`tests/access`](tests/access/anon-key.test.ts) tries to break in with the anon key.
- **Webhooks:** Telegram updates need the secret token, and Twilio messages need a valid signature. For payments, the
  server asks Omise about the charge and ignores what the webhook says about it. Each webhook refuses all requests until its keys are set.
- **No accounts:** the browser that makes a promise gets a random token, and needs it to invite, lock and post proof. The
  server stores only a hash.
- **Camera:** the phone counts by itself, and pictures only leave it if the owner chooses so. The browser blocks the camera
  pages from sending anything to other sites. [docs/camera.md](docs/camera.md) has the details.
- **GitHub:** each visitor's browser asks GitHub for the public work of the account in a promise. The server takes no part in
  it. What GitHub returns is written by strangers, so the page only uses names and numbers that have the expected form.
- **Links:** anyone with a promise's link can read it, including names, notes, photos and clips. The browser removes hidden photo
  data, such as the location, before sending. Telegram IDs and invite codes are left out.

## Known gaps

- **A camera count can be faked,** with an old video, another person, or a changed app. It is only evidence for the judges.
- **Public work on GitHub can be staged,** with empty pushes or a program. It is only evidence too.
- **A judge's key lives in one browser.** Clearing its data loses the vote, unless they saved their private link. If too
  few judges can vote, the stake goes back to its owner after 30 days.
- **The owner's token lives in one browser too.** Without it nobody can post more proof, but the stake is safe.
- **Somebody could use up the relayer's test coins** by making many promises and voting on them. Each vote can only be changed
  10 times, and the page lets any wallet deliver votes if the relayer is empty. Keep little in it.
- **A stuck transaction blocks the relayer.** It does not raise the fee of a slow transaction by itself.
- There is no rate limiting. Add it at your host before you open an instance to the public.
- The demo's database listens on your whole network, with the public default keys of the Supabase CLI. Don't put anything
  private in it.
