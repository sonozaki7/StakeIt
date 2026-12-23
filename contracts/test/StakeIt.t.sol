// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base} from "./Base.sol";
import {StakeIt} from "../src/StakeIt.sol";

contract Refuses {
    StakeIt private immutable target;
    bool public accept;

    constructor(StakeIt target_) payable {
        target = target_;
    }

    function commit(StakeIt.Terms calldata t, address[] calldata r) external returns (uint256) {
        return target.commit{value: 0.01 ether}(t, r);
    }

    function settleTo(uint256 id, address to) external {
        target.settleTo(id, to);
    }

    function setAccept(bool value) external {
        accept = value;
    }

    receive() external payable {
        require(accept, "no thanks");
    }
}

/// Tries to be paid twice.
contract Reenters {
    StakeIt private immutable target;
    uint256 public id;
    bool public blocked;

    constructor(StakeIt target_) payable {
        target = target_;
    }

    function commit(StakeIt.Terms calldata t, address[] calldata r) external {
        id = target.commit{value: 0.01 ether}(t, r);
    }

    receive() external payable {
        try target.settle(id) {}
        catch {
            blocked = true;
        }
    }
}

/// Returns a huge blob when paid, to waste the caller's gas.
contract NeedsGas {
    uint256 private immutable NEEDED;

    constructor(uint256 needed) {
        NEEDED = needed;
    }

    receive() external payable {
        require(gasleft() >= NEEDED, "more gas please");
    }
}

contract ReturnBomb {
    receive() external payable {
        assembly {
            revert(0, 1000000)
        }
    }
}

/// A smart wallet that approves any signature.
contract SmartWallet {
    function isValidSignature(bytes32, bytes calldata) external pure returns (bytes4) {
        return 0x1626ba7e;
    }
}

contract StakeItTest is Base {
    // ---------------------------------------------------------------- results

    function test_KeptPromiseReturnsEverythingToStaker() public {
        uint256 id = commit(terms());
        assertEq(staker.balance, 1 ether - STAKE);
        vm.warp(block.timestamp + 28 days);
        for (uint8 p = 0; p < 3; ++p) {
            decide(id, p, true);
        }
        vm.warp(stakeIt.votingEndsAt(id));
        vm.prank(stranger);
        stakeIt.settle(id);
        assertEq(staker.balance, 1 ether);
        assertEq(address(stakeIt).balance, 0);
    }

    function test_BrokenPromisePaysTheChosenAddress() public {
        uint256 id = commit(terms());
        vm.warp(block.timestamp + 28 days);
        decide(id, 0, false);
        decide(id, 1, false);
        vm.warp(stakeIt.votingEndsAt(id));
        stakeIt.settle(id);
        assertEq(charity.balance, STAKE);
        assertEq(staker.balance, 1 ether - STAKE);
    }

    function test_BrokenPromiseCanLockTheStakeInstead() public {
        StakeIt.Terms memory t = terms();
        t.failureDestination = staker;
        t.lockDuration = 365 days;
        uint256 id = commit(t);
        vm.warp(block.timestamp + 28 days);
        decide(id, 0, false);
        decide(id, 1, false);
        uint256 free = stakeIt.votingEndsAt(id) + 365 days;
        assertEq(stakeIt.releaseTime(id), free);
        vm.warp(free - 1);
        vm.expectRevert(abi.encodeWithSelector(StakeIt.TooEarly.selector, free));
        stakeIt.settle(id);
        vm.warp(free);
        stakeIt.settle(id);
        assertEq(staker.balance, 1 ether);
    }

    function test_SilentFriendsNeverCostTheStake() public {
        uint256 id = commit(terms());
        uint256 free = stakeIt.votingEndsAt(id) + 30 days;
        vm.warp(free - 1);
        vm.expectRevert(abi.encodeWithSelector(StakeIt.TooEarly.selector, free));
        stakeIt.settle(id);
        vm.warp(free);
        stakeIt.settle(id);
        assertEq(staker.balance, 1 ether);
    }

    // ------------------------------------------------------- no early way out

    function test_NobodyCanSettleEarlyEvenWithEveryVoteIn() public {
        uint256 id = commit(terms());
        vm.warp(block.timestamp + 28 days);
        for (uint8 p = 0; p < 4; ++p) {
            decide(id, p, true);
        }
        uint256 end = stakeIt.votingEndsAt(id);
        bytes memory tooEarly = abi.encodeWithSelector(StakeIt.TooEarly.selector, end);
        vm.startPrank(staker);
        vm.expectRevert(tooEarly);
        stakeIt.settle(id);
        vm.expectRevert(tooEarly);
        stakeIt.settleTo(id, stranger);
        vm.expectRevert(tooEarly);
        stakeIt.settleUnpayable(id);
    }

    function test_CannotSettleTwice() public {
        uint256 id = commit(terms());
        commit(terms()); // leaves someone else's stake in the contract
        vm.warp(stakeIt.releaseTime(id));
        stakeIt.settle(id);
        vm.expectRevert(StakeIt.AlreadySettled.selector);
        stakeIt.settle(id);
        assertEq(address(stakeIt).balance, STAKE);
    }

    function test_ReentrancyPaysOnce() public {
        Reenters attacker = new Reenters{value: 0.01 ether}(stakeIt);
        attacker.commit(terms(), friends);
        commit(terms());
        vm.warp(stakeIt.releaseTime(1));
        stakeIt.settle(1);
        assertTrue(attacker.blocked());
        assertEq(address(attacker).balance, 0.01 ether);
        assertEq(address(stakeIt).balance, STAKE);
    }

    function test_PlainTransfersAreRefused() public {
        vm.prank(staker);
        (bool ok,) = address(stakeIt).call{value: 1}("");
        assertFalse(ok);
    }

    // ----------------------------------------------------------------- voting

    function test_VoteNeedsThePeriodToBeOver() public {
        uint256 id = commit(terms());
        StakeIt.SignedVote memory v = signed(0, id, 1, true, 1);
        vm.warp(block.timestamp + 14 days - 1);
        vm.expectRevert(StakeIt.PeriodNotOver.selector);
        this.callDeliver(v);
        vm.warp(block.timestamp + 1);
        deliver(v);
        (uint8 kept,) = stakeIt.tallies(id, 1);
        assertEq(kept, 1);
    }

    function test_OnlyRefereesCount() public {
        uint256 id = commit(terms());
        vm.warp(block.timestamp + 28 days);
        vm.expectRevert(StakeIt.NotAReferee.selector);
        vm.prank(stranger);
        stakeIt.vote(id, 0, true);
        vm.expectRevert(StakeIt.NotAReferee.selector);
        vm.prank(staker);
        stakeIt.vote(id, 0, true);
    }

    function test_ForgedOrChangedVotesFail() public {
        uint256 id = commit(terms());
        uint256 other = commit(terms());
        vm.warp(block.timestamp + 28 days);
        StakeIt.SignedVote memory v = signed(0, id, 0, false, 1);

        StakeIt.SignedVote memory bad = signed(0, id, 0, false, 1);
        bad.kept = true;
        expectBadSignature(bad);
        bad = signed(0, id, 0, false, 1);
        bad.referee = friends[1];
        expectBadSignature(bad);
        bad = signed(0, id, 0, false, 1);
        bad.commitmentId = other;
        expectBadSignature(bad);
        bad = signed(0, id, 0, false, 1);
        bad.period = 1;
        expectBadSignature(bad);
        bad = signed(0, id, 0, false, 1);
        bad.revision = 2;
        expectBadSignature(bad);

        // Signed for this contract on another chain.
        vm.chainId(999);
        expectBadSignature(v);
        vm.chainId(31337);
        deliver(v);
    }

    function test_FriendCanCorrectAVoteAndOldOnesCannotReturn() public {
        uint256 id = commit(terms());
        vm.warp(block.timestamp + 28 days);
        StakeIt.SignedVote memory first = signed(0, id, 0, false, 1);
        deliver(first);
        deliver(signed(1, id, 0, false, 1));
        assertEq(stakeIt.getCommitment(id).missedPeriods, 1);

        deliver(signed(0, id, 0, true, 2));
        assertEq(stakeIt.getCommitment(id).missedPeriods, 0);
        (uint8 kept, uint8 missed) = stakeIt.tallies(id, 0);
        assertEq(kept, 1);
        assertEq(missed, 1);

        deliver(first);
        (kept, missed) = stakeIt.tallies(id, 0);
        assertEq(kept, 1);
        assertEq(missed, 1);
    }

    function test_RepeatedVotesDoNotBlockABatch() public {
        uint256 id = commit(terms());
        vm.warp(block.timestamp + 28 days);
        StakeIt.SignedVote[] memory votes = new StakeIt.SignedVote[](3);
        votes[0] = signed(0, id, 0, true, 1);
        votes[1] = signed(0, id, 0, true, 1);
        votes[2] = signed(1, id, 0, true, 1);
        // Somebody delivers one of them first.
        deliver(votes[0]);
        stakeIt.submitVotes(votes);
        (uint8 kept,) = stakeIt.tallies(id, 0);
        assertEq(kept, 2);
    }

    function test_OneForgedVoteStopsTheWholeBatch() public {
        uint256 id = commit(terms());
        vm.warp(block.timestamp + 28 days);
        StakeIt.SignedVote[] memory votes = new StakeIt.SignedVote[](2);
        votes[0] = signed(0, id, 0, true, 1);
        votes[1] = signed(1, id, 0, true, 1);
        votes[1].kept = false;
        vm.expectRevert(StakeIt.BadSignature.selector);
        stakeIt.submitVotes(votes);
        (uint8 kept,) = stakeIt.tallies(id, 0);
        assertEq(kept, 0);
    }

    function test_SignedVotesFromStrangersFail() public {
        uint256 id = commit(terms());
        vm.warp(block.timestamp + 28 days);
        friends[0] = vm.addr(9999);
        keys[0] = 9999;
        for (uint64 revision = 0; revision < 2; ++revision) {
            StakeIt.SignedVote memory v = signed(0, id, 0, true, revision);
            vm.expectRevert(StakeIt.NotAReferee.selector);
            this.callDeliver(v);
        }
    }

    /// Found in review: skipping outdated votes used to hide these mistakes.
    function test_ImpossibleVotesFailEvenIfOutdated() public {
        uint256 id = commit(terms());
        vm.warp(block.timestamp + 7 days);
        StakeIt.SignedVote memory outOfRange = signed(0, id, 99, true, 0);
        vm.expectRevert(StakeIt.InvalidTerms.selector);
        this.callDeliver(outOfRange);
        StakeIt.SignedVote memory early = signed(0, id, 1, true, 0);
        vm.expectRevert(StakeIt.PeriodNotOver.selector);
        this.callDeliver(early);
    }

    function test_RevisionsFromTheFutureAreRefused() public {
        uint256 id = commit(terms());
        vm.warp(block.timestamp + 7 days);
        uint64 limit = uint64(block.timestamp + 1 days) * 1000;
        StakeIt.SignedVote memory v = signed(0, id, 0, false, limit + 1);
        vm.expectRevert(StakeIt.RevisionInFuture.selector);
        this.callDeliver(v);

        // The highest one allowed can still be corrected.
        deliver(signed(0, id, 0, false, limit));
        vm.prank(friends[0]);
        stakeIt.vote(id, 0, true);
        (uint8 kept, uint8 missed) = stakeIt.tallies(id, 0);
        assertEq(kept, 1);
        assertEq(missed, 0);
    }

    function test_DecidedResultIsFinalWhenVotingEnds() public {
        uint256 id = commit(terms());
        vm.warp(block.timestamp + 28 days);
        decide(id, 0, false);
        decide(id, 1, false);
        vm.warp(stakeIt.votingEndsAt(id));
        deliver(signed(0, id, 0, true, 9));
        assertEq(stakeIt.getCommitment(id).missedPeriods, 2);
        vm.expectRevert(StakeIt.VotingClosed.selector);
        vm.prank(friends[0]);
        stakeIt.vote(id, 0, true);
    }

    /// Found in review: the fourth vote decides the result, and the fifth used to
    /// undo the whole batch.
    function test_LateBatchCountsInAnyOrder() public {
        uint256 id = commit(terms());
        vm.warp(stakeIt.votingEndsAt(id) + 1 days);
        StakeIt.SignedVote[] memory votes = new StakeIt.SignedVote[](5);
        votes[0] = signed(0, id, 0, false, 1);
        votes[1] = signed(1, id, 0, false, 1);
        votes[2] = signed(0, id, 1, false, 1);
        votes[3] = signed(1, id, 1, false, 1);
        votes[4] = signed(2, id, 2, true, 1);
        stakeIt.submitVotes(votes);
        assertEq(uint8(stakeIt.outcome(id)), uint8(StakeIt.Outcome.Broken));
        stakeIt.settle(id);
        assertEq(charity.balance, STAKE);
    }

    function test_LateVotesCanStillDecideAnOpenResult() public {
        uint256 id = commit(terms());
        vm.warp(stakeIt.votingEndsAt(id) + 10 days);
        for (uint8 p = 0; p < 3; ++p) {
            decide(id, p, true);
        }
        stakeIt.settle(id);
        assertEq(staker.balance, 1 ether);
    }

    function test_FriendsCanVoteFromTheirOwnAccount() public {
        uint256 id = commit(terms());
        vm.warp(block.timestamp + 7 days);
        vm.startPrank(friends[0]);
        stakeIt.vote(id, 0, false);
        stakeIt.vote(id, 0, true);
        (uint8 kept, uint8 missed) = stakeIt.tallies(id, 0);
        assertEq(kept, 1);
        assertEq(missed, 0);
    }

    function test_SmartWalletsCanSign() public {
        friends[0] = address(new SmartWallet());
        uint256 id = commit(terms());
        vm.warp(block.timestamp + 7 days);
        deliver(StakeIt.SignedVote(friends[0], id, 0, true, 1, "anything"));
        (uint8 kept,) = stakeIt.tallies(id, 0);
        assertEq(kept, 1);
    }

    function test_NoVotesAfterSettling() public {
        uint256 id = commit(terms());
        vm.warp(stakeIt.releaseTime(id));
        stakeIt.settle(id);
        deliver(signed(0, id, 0, true, 1));
        (uint8 kept,) = stakeIt.tallies(id, 0);
        assertEq(kept, 0);
        vm.expectRevert(StakeIt.AlreadySettled.selector);
        vm.prank(friends[0]);
        stakeIt.vote(id, 0, true);
    }

    function test_HalfTheFriendsIsNotEnough() public {
        friends.pop();
        uint256 id = commit(terms());
        vm.warp(block.timestamp + 28 days);
        for (uint8 p = 0; p < 4; ++p) {
            deliver(signed(0, id, p, true, 1));
            deliver(signed(1, id, p, false, 1));
        }
        assertEq(uint8(stakeIt.outcome(id)), uint8(StakeIt.Outcome.Undecided));
    }

    // ------------------------------------------------------- nothing is stuck

    function test_StakerWhoCannotReceiveCanRedirect() public {
        Refuses wallet = new Refuses{value: 0.01 ether}(stakeIt);
        uint256 id = wallet.commit(terms(), friends);
        vm.warp(stakeIt.releaseTime(id));
        vm.expectRevert(StakeIt.PaymentFailed.selector);
        stakeIt.settle(id);
        vm.expectRevert(StakeIt.NotAllowed.selector);
        vm.prank(stranger);
        stakeIt.settleTo(id, stranger);
        wallet.settleTo(id, charity);
        assertEq(charity.balance, STAKE);
    }

    function test_StakerCannotRedirectABrokenPromise() public {
        uint256 id = commit(terms());
        vm.warp(block.timestamp + 28 days);
        decide(id, 0, false);
        decide(id, 1, false);
        vm.warp(stakeIt.votingEndsAt(id));
        vm.expectRevert(StakeIt.NotAllowed.selector);
        vm.prank(staker);
        stakeIt.settleTo(id, staker);
    }

    function brokenWith(address destination) internal returns (uint256 id) {
        StakeIt.Terms memory t = terms();
        t.failureDestination = destination;
        id = commit(t);
        vm.warp(block.timestamp + 28 days);
        decide(id, 0, false);
        decide(id, 1, false);
        vm.warp(stakeIt.votingEndsAt(id));
        vm.expectRevert(StakeIt.PaymentFailed.selector);
        stakeIt.settle(id);
        vm.expectRevert();
        stakeIt.settleUnpayable(id);
        vm.warp(stakeIt.votingEndsAt(id) + 180 days);
    }

    function test_UnpayableDestinationIsBurnedAfter180Days() public {
        uint256 id = brokenWith(address(new Refuses(stakeIt)));
        stakeIt.settleUnpayable(id);
        assertEq(stakeIt.BURN_ADDRESS().balance, STAKE);
    }

    function test_ReturnBombCannotBlockTheBurn() public {
        uint256 id = brokenWith(address(new ReturnBomb()));
        stakeIt.settleUnpayable{gas: 6_000_000}(id);
        assertEq(stakeIt.BURN_ADDRESS().balance, STAKE);
    }

    function test_BurnIsNotUsedWhenTheDestinationWorksAgain() public {
        Refuses destination = new Refuses(stakeIt);
        uint256 id = brokenWith(address(destination));
        destination.setAccept(true);
        vm.expectRevert(StakeIt.NotEnoughGas.selector);
        stakeIt.settleUnpayable{gas: 400_000}(id);
        stakeIt.settleUnpayable(id);
        assertEq(address(destination).balance, STAKE);
        assertEq(stakeIt.BURN_ADDRESS().balance, 0);
    }

    /// Found in review: a caller could pass just too little gas and force a burn.
    function test_CannotStarveAnExpensiveDestinationToForceABurn() public {
        NeedsGas destination = new NeedsGas(4_900_000);
        StakeIt.Terms memory t = terms();
        t.failureDestination = address(destination);
        uint256 id = commit(t);
        vm.warp(block.timestamp + 28 days);
        decide(id, 0, false);
        decide(id, 1, false);
        vm.warp(stakeIt.votingEndsAt(id) + 180 days);

        uint256 start = vm.snapshotState();
        for (uint256 gas_ = 200_000; gas_ <= 6_000_000; gas_ += 50_000) {
            (bool ok,) = address(stakeIt).call{gas: gas_}(abi.encodeCall(StakeIt.settleUnpayable, (id)));
            assertEq(stakeIt.BURN_ADDRESS().balance, 0);
            assertEq(address(destination).balance, ok ? STAKE : 0);
            vm.revertToState(start);
        }
        stakeIt.settleUnpayable{gas: 6_000_000}(id);
        assertEq(address(destination).balance, STAKE);
    }

    function test_ReturnedStakeCannotBeBurned() public {
        uint256 id = commit(terms());
        vm.warp(stakeIt.votingEndsAt(id) + 181 days);
        vm.expectRevert(StakeIt.NotAllowed.selector);
        stakeIt.settleUnpayable(id);
    }

    // ------------------------------------------------------------------ terms

    function test_RefereesMustBeFair() public {
        address[4] memory bad = [address(0), staker, charity, friends[0]];
        for (uint256 i = 0; i < bad.length; ++i) {
            address[] memory list = new address[](2);
            list[0] = friends[0];
            list[1] = bad[i];
            vm.expectRevert(abi.encodeWithSelector(StakeIt.InvalidReferee.selector, bad[i]));
            vm.prank(staker);
            stakeIt.commit{value: STAKE}(terms(), list);
        }
        vm.expectRevert(StakeIt.InvalidTerms.selector);
        vm.prank(staker);
        stakeIt.commit{value: STAKE}(terms(), new address[](0));
        vm.expectRevert(StakeIt.InvalidTerms.selector);
        vm.prank(staker);
        stakeIt.commit{value: STAKE}(terms(), new address[](10));
    }

    function test_StakeLimits() public {
        vm.startPrank(staker);
        vm.expectRevert(StakeIt.InvalidStake.selector);
        stakeIt.commit(terms(), friends);
        vm.expectRevert(StakeIt.InvalidStake.selector);
        stakeIt.commit{value: 0.05 ether + 1}(terms(), friends);
        stakeIt.commit{value: 0.05 ether}(terms(), friends);
    }

    function test_BadTermsAreRefused() public {
        StakeIt.Terms memory t = terms();
        t.periods = 0;
        expectBadTerms(t);
        t = terms();
        t.periods = 53;
        expectBadTerms(t);
        t = terms();
        t.requiredKept = 0;
        expectBadTerms(t);
        t = terms();
        t.requiredKept = 5;
        expectBadTerms(t);
        t = terms();
        t.periodLength = 59;
        expectBadTerms(t);
        t = terms();
        t.periodLength = 31 days + 1;
        expectBadTerms(t);
        t = terms();
        t.votingWindow = 59;
        expectBadTerms(t);
        t = terms();
        t.votingWindow = 30 days + 1;
        expectBadTerms(t);
        t = terms();
        t.lockDuration = 1;
        expectBadTerms(t);
        t = terms();
        t.failureDestination = staker;
        expectBadTerms(t);
        t.lockDuration = 30 days - 1;
        expectBadTerms(t);
        t.lockDuration = 4 * 365 days + 1;
        expectBadTerms(t);
    }

    function test_BadDestinationsAreRefused() public {
        StakeIt.Terms memory t = terms();
        t.failureDestination = address(0);
        vm.expectRevert(StakeIt.InvalidDestination.selector);
        commitRaw(t);
        t.failureDestination = address(stakeIt);
        vm.expectRevert(StakeIt.InvalidDestination.selector);
        commitRaw(t);
    }

    function test_UnknownCommitment() public {
        vm.expectRevert(StakeIt.UnknownCommitment.selector);
        stakeIt.settle(1);
    }

    // ---------------------------------------------------------------- helpers

    function callDeliver(StakeIt.SignedVote calldata v) external {
        deliver(v);
    }

    function commitRaw(StakeIt.Terms memory t) internal {
        vm.prank(staker);
        stakeIt.commit{value: STAKE}(t, friends);
    }

    function expectBadTerms(StakeIt.Terms memory t) internal {
        vm.expectRevert(StakeIt.InvalidTerms.selector);
        commitRaw(t);
    }

    function expectBadSignature(StakeIt.SignedVote memory v) internal {
        vm.expectRevert(StakeIt.BadSignature.selector);
        this.callDeliver(v);
    }
}
