# Proof

A stake only works if somebody can tell whether you kept your word. In StakeIt that is always your friends. Proof helps
them: it **shows** what you did, and it never decides about the stake by itself.

| Proof | Today |
| --- | --- |
| A note or a photo | Works |
| [Your phone counts squats and pull-ups](camera.md) | Works |
| Public work on GitHub | Works |
| Proof from other apps, checked by mathematics | Next, see below |

## Public work on GitHub

Promise to push code on some days of every week, and name your GitHub account. Under every week, your friends see on which
days there was public work, with links to look at it.

**The StakeIt server has no part in this.** The browser of whoever opens the page asks GitHub directly. There is no key, no
login and no copy on our server. You do trust the code of the page, as everywhere in StakeIt. The account and the number of days are part of the promise, which is locked in on the
chain.

- **What counts:** a push, a new branch, or a new pull request in a public repository.
- **When it counts:** at the time GitHub received it. The dates inside commits do not matter, because anybody can write any
  date there.
- **Days** are 24 hours long and start at the time of day the promise started, so everybody sees the same days.
- **Whose account:** put the code from the promise page in the description of a public gist, and the page shows your friends
  that the account is yours.

What it cannot tell:

- A push can be empty, tiny, or made by a program. The links are there so that your friends can look.
- Another person can push with your account, if you let them.
- GitHub shows only the last 30 days and 300 events, and new ones can take minutes or hours to appear. The page says
  when something may be missing, so vote soon after a week ends.
- Private work does not show up. If you rename your account, the page no longer finds it.

GitHub sees the internet address of everybody who opens such a promise, as with any visit to GitHub. It is not told which
promise it is. Without a login GitHub answers 60 questions an hour for each internet address, and opening a promise takes
two to four. An open page asks again every 15 minutes.

## Next: proof from other apps

The goal is to show "I finished 5 lessons" or "I ran 20 km" from an app's own website, without handing over a password and
without the app's help. Zero-knowledge proofs of a web session (zkTLS) can do that: they show that a website really said
something, and hide everything else.

We looked at two ways:

- **[TLSNotary](https://tlsnotary.org)** is open source and needs no company. It does need a browser extension and a
  notary, a server that takes part in the connection. If the person who made the promise runs the notary, the proof is
  worth nothing, so somebody else has to.
- **[Reclaim Protocol](https://reclaimprotocol.org)** works on phones and is easier to build in, but needs a developer
  account and its own network of helpers.

The simulated proofs of the first prototype are gone, and there will be no button until a real one works.

Not every app allows this. Strava's terms do not let other people see your data through its API, and Duolingo and LeetCode
do not allow automated reading. Apple Health and Health Connect only talk to apps on the
phone, not to a website.

## Could a proof ever decide by itself?

Not today. Every proof above has a hole that a person sees and a program does not: an old video, an empty push, a borrowed
account. If one ever decides about a stake, it needs a change to the contract, a written list of the ways to cheat it, and an
independent review first.
