// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {StakeIt} from "../src/StakeIt.sol";

/// Many people locking, voting, waiting and settling in a random order.
contract Handler is Test {
    StakeIt public immutable stakeIt;
    address[] public judges;
    uint256 public locked;
    uint256 public paid;
    uint256 public settledCount;
    uint256 public brokenCount;
    bool public ruleBroken;
    uint256 public clock = 1_800_000_000;

    constructor(StakeIt target) {
        stakeIt = target;
        for (uint256 i = 0; i < 9; ++i) {
            judges.push(vm.addr(500 + i));
        }
    }

    modifier onTime() {
        vm.warp(clock);
        _;
    }

    function stakerOf(uint256 n) public pure returns (address) {
        return address(uint160(0x10000 + (n % 4)));
    }

    function commit(uint256 who, uint256 amount, uint8 periods, uint8 required, uint8 count, uint8 mode)
        external
        onTime
    {
        address staker = stakerOf(who);
        amount = bound(amount, 1, 0.05 ether);
        StakeIt.Terms memory t;
        t.periodLength = 7 days;
        t.votingWindow = 3 days;
        t.periods = uint8(bound(periods, 1, 4));
        t.requiredKept = uint8(bound(required, 1, t.periods));
        t.failureDestination = mode % 3 == 0 ? staker : mode % 3 == 1 ? address(0xC4A) : stakeIt.BURN_ADDRESS();
        t.lockDuration = mode % 3 == 0 ? 60 days : 0;
        address[] memory list = new address[](bound(count, 1, 3));
        for (uint256 i = 0; i < list.length; ++i) {
            list[i] = judges[i];
        }
        vm.deal(staker, amount);
        vm.prank(staker);
        stakeIt.commit{value: amount}(t, list);
        locked += amount;
    }

    function vote(uint256 id, uint8 period, uint256 judge, bool kept) external onTime {
        uint256 count = stakeIt.commitmentCount();
        if (count == 0) return;
        id = bound(id, 1, count);
        StakeIt.Commitment memory c = stakeIt.getCommitment(id);
        period = uint8(bound(period, 0, c.terms.periods - 1));
        vm.prank(judges[judge % c.refereeCount]);
        try stakeIt.vote(id, period, kept) {
            if (c.settled || block.timestamp < c.startedAt + (uint256(period) + 1) * 7 days) ruleBroken = true;
        } catch {}
    }

    function wait_(uint256 time) external {
        clock += bound(time, 1 hours, 20 days);
        vm.warp(clock);
    }

    function settle(uint256 id, uint8 how) external onTime {
        uint256 count = stakeIt.commitmentCount();
        if (count == 0) return;
        id = bound(id, 1, count);
        StakeIt.Commitment memory c = stakeIt.getCommitment(id);
        StakeIt.Outcome result = stakeIt.outcome(id);
        bool broken = result == StakeIt.Outcome.Broken;
        address payee = broken ? c.terms.failureDestination : c.staker;
        uint256 before = payee.balance;
        uint256 due = stakeIt.releaseTime(id);

        bool ok;
        if (how % 3 == 0) {
            vm.prank(c.staker);
            try stakeIt.settleTo(id, c.staker) {
                ok = true;
            } catch {
                ok = false;
            }
            if (ok && payee != c.staker) ruleBroken = true;
        } else if (how % 3 == 1) {
            try stakeIt.settleUnpayable(id) {
                ok = true;
            } catch {
                ok = false;
            }
        } else {
            try stakeIt.settle(id) {
                ok = true;
            } catch {
                ok = false;
            }
            // Money is never stuck: once it is due, settling must work.
            if (!ok && !c.settled && block.timestamp >= due) ruleBroken = true;
        }
        if (!ok) return;
        if (c.settled || block.timestamp < due) ruleBroken = true;
        if (payee.balance != before + c.amount) ruleBroken = true;
        paid += c.amount;
        ++settledCount;
        if (broken) ++brokenCount;
    }
}

contract StakeItInvariantTest is Test {
    StakeIt private stakeIt;
    Handler private handler;

    function setUp() public {
        stakeIt = new StakeIt(0.05 ether);
        handler = new Handler(stakeIt);
        targetContract(address(handler));
    }

    /// forge-config: default.invariant.runs = 100
    function invariant_HoldsExactlyWhatIsStillLocked() public view {
        assertEq(address(stakeIt).balance, handler.locked() - handler.paid());
        uint256 open;
        for (uint256 id = 1; id <= stakeIt.commitmentCount(); ++id) {
            StakeIt.Commitment memory c = stakeIt.getCommitment(id);
            if (!c.settled) open += c.amount;
        }
        assertEq(address(stakeIt).balance, open);
    }

    function invariant_NoRuleWasBroken() public view {
        assertFalse(handler.ruleBroken());
    }

    function invariant_RefereesNeverGetPaid() public view {
        for (uint256 i = 0; i < 9; ++i) {
            assertEq(handler.judges(i).balance, 0);
        }
    }

    /// Proves the random runs really reach payouts, so the checks above mean something.
    function test_HandlerReachesEveryResult() public {
        for (uint256 i = 0; i < 400; ++i) {
            uint256 r = uint256(keccak256(abi.encode(i)));
            if (i % 8 == 0) handler.commit(r, r, uint8(r >> 8), uint8(r >> 16), uint8(r >> 24), uint8(r >> 32));
            else if (i % 8 == 5) handler.wait_(r);
            else if (i % 8 == 7) handler.settle(r, uint8(r >> 40));
            else handler.vote(r, uint8(r >> 48), r >> 56, r >> 64 & 1 == 0);
        }
        assertGt(handler.settledCount(), 5);
        assertGt(handler.brokenCount(), 0);
        assertFalse(handler.ruleBroken());
    }
}
