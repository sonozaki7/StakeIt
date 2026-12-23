// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base} from "./Base.sol";
import {StakeIt} from "../src/StakeIt.sol";

contract StakeItFuzzTest is Base {
    /// Compares the contract's running counts with a plain recount of every vote.
    function testFuzz_ResultMatchesARecount(uint256 seed, uint8 periods, uint8 required, uint8 friendCount) public {
        StakeIt.Terms memory t = terms();
        t.periods = uint8(bound(periods, 1, 8));
        t.requiredKept = uint8(bound(required, 1, t.periods));
        address[] memory judges = new address[](bound(friendCount, 1, 9));
        for (uint256 i = 0; i < judges.length; ++i) {
            judges[i] = vm.addr(9000 + i);
        }
        vm.prank(staker);
        uint256 id = stakeIt.commit{value: STAKE}(t, judges);
        vm.warp(block.timestamp + uint256(t.periods) * t.periodLength);

        uint8[9][8] memory latest; // 0 = no vote, 1 = kept, 2 = missed
        for (uint256 n = 0; n < 60; ++n) {
            uint256 r = uint256(keccak256(abi.encode(seed, n)));
            uint8 p = uint8(r % t.periods);
            uint256 j = (r >> 8) % judges.length;
            bool kept = (r >> 16) % 2 == 0;
            vm.prank(judges[j]);
            stakeIt.vote(id, p, kept);
            latest[p][j] = kept ? 1 : 2;
        }

        uint256 keptPeriods;
        uint256 missedPeriods;
        for (uint256 p = 0; p < t.periods; ++p) {
            uint256 yes;
            uint256 no;
            for (uint256 j = 0; j < judges.length; ++j) {
                if (latest[p][j] == 1) ++yes;
                if (latest[p][j] == 2) ++no;
            }
            if (yes > judges.length / 2) ++keptPeriods;
            if (no > judges.length / 2) ++missedPeriods;
        }
        StakeIt.Outcome expected = keptPeriods >= t.requiredKept
            ? StakeIt.Outcome.Kept
            : t.periods - missedPeriods < t.requiredKept ? StakeIt.Outcome.Broken : StakeIt.Outcome.Undecided;

        assertEq(uint8(stakeIt.outcome(id)), uint8(expected));
        vm.warp(stakeIt.releaseTime(id));
        stakeIt.settle(id);
        assertEq(charity.balance, expected == StakeIt.Outcome.Broken ? STAKE : 0);
        assertEq(staker.balance, expected == StakeIt.Outcome.Broken ? 1 ether - STAKE : 1 ether);
    }

    function testFuzz_NeverPaysBeforeVotingEnds(uint256 when, bool kept) public {
        uint256 id = commit(terms());
        uint256 end = stakeIt.votingEndsAt(id);
        uint256 last = block.timestamp + 28 days;
        when = bound(when, block.timestamp, end - 1);
        if (when >= last) {
            vm.warp(last);
            for (uint8 p = 0; p < 4; ++p) {
                decide(id, p, kept);
            }
        }
        vm.warp(when);
        vm.expectRevert();
        stakeIt.settle(id);
        assertEq(address(stakeIt).balance, STAKE);
    }

    function testFuzz_RandomSignaturesFail(bytes calldata signature, uint8 period, bool kept, uint64 revision) public {
        uint256 id = commit(terms());
        vm.warp(block.timestamp + 28 days);
        StakeIt.SignedVote[] memory votes = new StakeIt.SignedVote[](1);
        votes[0] = StakeIt.SignedVote(friends[0], id, period, kept, revision, signature);
        vm.expectRevert(StakeIt.BadSignature.selector);
        stakeIt.submitVotes(votes);
    }

    function testFuzz_AnyValidTermsCanAlwaysBeSettled(
        uint32 periodLength,
        uint32 votingWindow,
        uint32 lock,
        uint8 periods,
        uint8 required,
        bool toSelf,
        uint96 amount
    ) public {
        StakeIt.Terms memory t;
        t.goalHash = bytes32(uint256(1));
        t.periodLength = uint32(bound(periodLength, 1 minutes, 31 days));
        t.votingWindow = uint32(bound(votingWindow, 1 minutes, 30 days));
        t.periods = uint8(bound(periods, 1, 52));
        t.requiredKept = uint8(bound(required, 1, t.periods));
        t.failureDestination = toSelf ? staker : charity;
        t.lockDuration = toSelf ? uint32(bound(lock, 30 days, 4 * 365 days)) : 0;
        uint256 value = bound(amount, 1, 0.05 ether);
        vm.prank(staker);
        uint256 id = stakeIt.commit{value: value}(t, friends);
        vm.warp(stakeIt.releaseTime(id));
        stakeIt.settle(id);
        assertEq(staker.balance, 1 ether);
    }
}
