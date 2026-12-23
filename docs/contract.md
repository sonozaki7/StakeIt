# How the stake contract works

[`contracts/src/StakeIt.sol`](../contracts/src/StakeIt.sol) holds the stake. It is **not audited**. The deploy script only
runs on a local chain or on Base Sepolia, a test network where the coins have no value.

## The life of a stake

1. **Lock.** You send ETH with the terms: how many periods, how long each one is, how many you must keep, your friends'
   addresses (1 to 9), and where the stake goes if you fail. Nothing can be changed after this.
2. **Vote.** When a period ends, each friend can vote "kept" or "missed". A period is decided when more than half of all
   the friends agree. Friends sign votes without paying, and anyone can deliver them.
3. **Correct.** A friend can change a vote until voting closes. That is how you settle a disagreement: talk to them. If there is
   no result when voting closes, votes and changes still count until there is one.
4. **Settle.** Anyone can trigger the payout, from the time shown in the table.

| Result | Where the stake goes | When |
| --- | --- | --- |
| You kept enough periods | All of it to you | When voting closes |
| You missed too many | All of it to the destination you chose | When voting closes |
| You missed too many, and chose to lock it | All of it to you | After the lock you chose, 30 days to 4 years |
| Your friends did not decide | All of it to you | 30 days after voting closes |

## What nobody can do

- **Take the stake out early.** There is no such function, for you or for anyone else.
- **Run off with it.** The contract has no owner, admin, fee, pause or upgrade.
- **Profit from your failure as a voter.** A friend's address cannot be the destination. There is no pot, and nobody else
  can put money on the result.

## When things go wrong

- **Our server disappears.** The stake is safe, and anyone can trigger the payout. But friends sign their votes on our
  page, so votes that were not delivered yet are lost with it, and new ones are not possible. If that leaves no result, the whole stake goes
  back to you.
- **Friends go silent.** Silence never costs you the stake. Late votes still count while there is no result and the
  stake has not been paid back. From 30 days after voting closes, whichever comes first wins: a deciding vote or the payout.
- **The destination refuses the payment.** Anyone can try again. After 180 days the stake can be burned instead, if the
  destination still refuses it when offered at least 5 million gas. It never comes back to you, so picking a broken address is not
  a way out.
- **Your own wallet cannot receive ETH.** Call `settleTo` from that wallet to send your returned stake to another
  address. The app has no button for this yet.

## Limits you should know

- **You choose the judges.** The contract cannot tell whether a friend is honest, or whether you made up the friend.
  It stops you from quietly changing your mind, not from cheating on purpose.
- **A friend could use a second address** as the destination. The contract cannot see that two addresses belong to one
  person. Check the destination before you lock.
- **If you lose your wallet, a returned stake is lost with it.** Nobody can recover it for you.
- **The destination is only an address.** The contract does not know whether it belongs to a real charity.
- **Votes, amounts and addresses are public.** The text of your goal is not on the chain, only a hash
  of it. The app keeps the text, and anyone with the promise's link can read it.
- **A stake is capped** at the limit set when the contract was deployed.
- Rules on stakes, custody and crypto differ between countries. This page explains how the code works. It is not legal
  advice.

## Tests

```bash
npm run test:contracts
```

Unit tests cover each rule and each attack we could think of. Fuzz tests compare the result with a separate recount of
random votes. Invariant tests run random actions by many people, and check that the contract always holds exactly the
stakes that are still locked.
