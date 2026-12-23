# Security

StakeIt is under development and has not been audited. Don't use it with real money.

## Report a problem

Please don't open a public issue. Use GitHub's private form instead: **Security → Report a vulnerability**, or
<https://github.com/sonozaki7/StakeIt/security/advisories/new>.

Tell us what an attacker could do, and the steps to repeat it. Only test against your own copy.

## How access works

- **Database:** only the server can reach it, with the Supabase service role key. The public roles have no policies and
  no table privileges. [`supabase/tests/access_test.sql`](supabase/tests/access_test.sql) checks this for every table,
  and [`tests/access`](tests/access/anon-key.test.ts) tries to break in with the anon key.
- **Webhooks:** Telegram updates need the secret token, and Twilio messages need a valid signature. For payments, the
  server asks Omise about the charge and ignores what the webhook says about it. Each webhook refuses all requests until its keys are set.
- **Web goals:** there are no accounts. The browser that makes a goal gets a random token and needs it to post progress.
  The server stores only a hash.
- **Goal links:** anyone with a goal's link can read it, including notes and photos. Phone numbers, Telegram IDs and
  locations are left out.

## Known gaps

- There is no rate limiting. Add it at your host before you open an instance to the public.
- Next.js 14 no longer gets security fixes. The image optimizer, where the worst holes are, is switched off.
