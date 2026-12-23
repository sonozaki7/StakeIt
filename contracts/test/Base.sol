// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {StakeIt} from "../src/StakeIt.sol";

abstract contract Base is Test {
    uint256 internal constant STAKE = 0.01 ether;

    StakeIt internal stakeIt;
    address internal staker = makeAddr("staker");
    address internal charity = makeAddr("charity");
    address internal stranger = makeAddr("stranger");
    uint256[] internal keys;
    address[] internal friends;

    function setUp() public virtual {
        stakeIt = new StakeIt(0.05 ether);
        vm.warp(1_800_000_000);
        vm.deal(staker, 1 ether);
        for (uint256 i = 1; i <= 3; ++i) {
            keys.push(i * 1111);
            friends.push(vm.addr(i * 1111));
        }
    }

    /// Four weeks, three must be kept, three friends, broken promises pay the charity.
    function terms() internal view returns (StakeIt.Terms memory) {
        return StakeIt.Terms({
            goalHash: keccak256("Read every day"),
            failureDestination: charity,
            periodLength: 7 days,
            votingWindow: 3 days,
            lockDuration: 0,
            periods: 4,
            requiredKept: 3
        });
    }

    function commit(StakeIt.Terms memory t) internal returns (uint256) {
        vm.prank(staker);
        return stakeIt.commit{value: STAKE}(t, friends);
    }

    function signed(uint256 friend, uint256 id, uint8 period, bool kept, uint64 revision)
        internal
        view
        returns (StakeIt.SignedVote memory)
    {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(keys[friend], stakeIt.hashVote(id, period, kept, revision));
        return StakeIt.SignedVote(friends[friend], id, period, kept, revision, abi.encodePacked(r, s, v));
    }

    function deliver(StakeIt.SignedVote memory v) internal {
        StakeIt.SignedVote[] memory votes = new StakeIt.SignedVote[](1);
        votes[0] = v;
        vm.prank(stranger);
        stakeIt.submitVotes(votes);
    }

    /// Two of three friends vote the same way, which decides the period.
    function decide(uint256 id, uint8 period, bool kept) internal {
        deliver(signed(0, id, period, kept, 1));
        deliver(signed(1, id, period, kept, 1));
    }
}
