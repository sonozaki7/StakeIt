// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";

/// @title StakeIt
/// @notice Holds a stake behind a promise you make to yourself.
///
/// You lock ETH and name the friends who will judge you. After each period they
/// vote on whether you kept your promise.
///
///   - Kept enough periods:    all of it comes back to you.
///   - Missed too many:        it goes to the destination you chose at the start.
///   - Friends never decided:  all of it comes back to you, 30 days later.
///
/// Every rule is fixed when the stake is locked. This contract has no owner, no
/// fee, no pause and no upgrade. Votes are signed messages that anyone can
/// deliver, and anyone can trigger the payout, so no server has to stay online.
///
/// Not audited.
contract StakeIt is EIP712 {
    enum Outcome {
        Undecided,
        Kept,
        Broken
    }

    /// @param goalHash Hash of the goal's text, so the text itself stays private.
    /// @param failureDestination Gets the stake if the promise is broken. Use your
    ///        own address to lock the stake for `lockDuration` instead.
    /// @param periodLength Seconds in one period, for example a week.
    /// @param votingWindow Seconds after the last period in which votes can change.
    /// @param lockDuration Extra seconds before a broken promise returns to you.
    ///        Zero unless `failureDestination` is you.
    /// @param periods How many periods the promise lasts.
    /// @param requiredKept How many of them you must keep.
    struct Terms {
        bytes32 goalHash;
        address failureDestination;
        uint32 periodLength;
        uint32 votingWindow;
        uint32 lockDuration;
        uint8 periods;
        uint8 requiredKept;
    }

    struct Commitment {
        Terms terms;
        address staker;
        uint96 amount;
        uint64 startedAt;
        uint8 refereeCount;
        uint8 keptPeriods;
        uint8 missedPeriods;
        bool settled;
    }

    struct Ballot {
        uint64 revision;
        bool kept;
    }

    struct Tally {
        uint8 kept;
        uint8 missed;
    }

    struct SignedVote {
        address referee;
        uint256 commitmentId;
        uint8 period;
        bool kept;
        uint64 revision;
        bytes signature;
    }

    bytes32 public constant VOTE_TYPEHASH =
        keccak256("Vote(uint256 commitmentId,uint8 period,bool kept,uint64 revision)");
    address public constant BURN_ADDRESS = 0x000000000000000000000000000000000000dEaD;

    uint256 public constant MAX_REFEREES = 9;
    uint256 public constant MAX_PERIODS = 52;
    uint256 public constant MIN_PERIOD_LENGTH = 1 minutes;
    uint256 public constant MAX_PERIOD_LENGTH = 31 days;
    uint256 public constant MIN_VOTING_WINDOW = 1 minutes;
    uint256 public constant MAX_VOTING_WINDOW = 30 days;
    uint256 public constant MIN_LOCK = 30 days;
    uint256 public constant MAX_LOCK = 4 * 365 days;
    /// @notice Extra wait before an undecided stake returns.
    uint256 public constant UNDECIDED_DELAY = 30 days;
    /// @notice After this long, a stake its destination cannot receive may be burned.
    uint256 public constant UNPAYABLE_DELAY = 180 days;
    /// @notice A destination is offered at least this much gas before it counts as refusing.
    uint256 public constant PAYMENT_GAS = 5_000_000;
    /// @notice How far ahead of the clock a signed revision may be.
    uint256 public constant MAX_CLOCK_DRIFT = 1 days;

    /// @notice Largest stake accepted. Kept low because this code is not audited.
    uint256 public immutable maxStake;

    uint256 public commitmentCount;

    mapping(uint256 id => Commitment) private _commitments;
    mapping(uint256 id => address[]) private _referees;
    mapping(uint256 id => mapping(address account => bool)) public isReferee;
    mapping(uint256 id => mapping(uint8 period => mapping(address referee => Ballot))) public ballots;
    mapping(uint256 id => mapping(uint8 period => Tally)) public tallies;

    event Committed(uint256 indexed id, address indexed staker, bytes32 indexed goalHash, uint256 amount);
    event Voted(uint256 indexed id, uint8 indexed period, address indexed referee, bool kept, uint64 revision);
    event Settled(uint256 indexed id, Outcome outcome, address indexed paidTo, uint256 amount);

    error InvalidStake();
    error InvalidTerms();
    error InvalidDestination();
    error InvalidReferee(address referee);
    error UnknownCommitment();
    error AlreadySettled();
    error NotAReferee();
    error PeriodNotOver();
    error RevisionInFuture();
    error VotingClosed();
    error BadSignature();
    error TooEarly(uint256 availableAt);
    error NotAllowed();
    error PaymentFailed();
    error NotEnoughGas();

    constructor(uint256 maxStake_) EIP712("StakeIt", "1") {
        if (maxStake_ == 0 || maxStake_ > type(uint96).max) revert InvalidStake();
        maxStake = maxStake_;
    }

    // ------------------------------------------------------------------ lock

    /// @notice Locks the ETH you send behind your promise. This cannot be undone.
    function commit(Terms calldata terms, address[] calldata referees) external payable returns (uint256 id) {
        if (msg.value == 0 || msg.value > maxStake) revert InvalidStake();
        _checkTerms(terms);

        uint256 count = referees.length;
        if (count == 0 || count > MAX_REFEREES) revert InvalidTerms();

        id = ++commitmentCount;
        for (uint256 i = 0; i < count; ++i) {
            address referee = referees[i];
            // A judge may not be the person judged, and may not gain from a "missed" vote.
            if (
                referee == address(0) || referee == msg.sender || referee == terms.failureDestination
                    || isReferee[id][referee]
            ) revert InvalidReferee(referee);
            isReferee[id][referee] = true;
        }
        _referees[id] = referees;

        Commitment storage c = _commitments[id];
        c.terms = terms;
        c.staker = msg.sender;
        c.amount = uint96(msg.value);
        c.startedAt = uint64(block.timestamp);
        c.refereeCount = uint8(count);

        emit Committed(id, msg.sender, terms.goalHash, msg.value);
    }

    // ------------------------------------------------------------------ vote

    /// @notice Votes from the referee's own account.
    function vote(uint256 id, uint8 period, bool kept) external {
        uint64 next = ballots[id][period][msg.sender].revision + 1;
        uint64 nowMs = uint64(block.timestamp) * 1000;
        _recordVote(id, period, msg.sender, kept, next > nowMs ? next : nowMs);
    }

    /// @notice Delivers votes that referees signed. Anyone may call this.
    /// @dev A referee changes a vote by signing the same period again with a
    ///      higher revision, which is the time in milliseconds. Votes that no
    ///      longer count are skipped, so they cannot block the rest of a batch.
    ///      Anything forged or never valid reverts the whole batch.
    function submitVotes(SignedVote[] calldata votes) external {
        for (uint256 i = 0; i < votes.length; ++i) {
            SignedVote calldata v = votes[i];
            bytes32 digest = hashVote(v.commitmentId, v.period, v.kept, v.revision);
            if (!SignatureChecker.isValidSignatureNow(v.referee, digest, v.signature)) revert BadSignature();
            // A revision near the maximum could never be corrected.
            if (v.revision > (block.timestamp + MAX_CLOCK_DRIFT) * 1000) revert RevisionInFuture();

            Commitment storage c = _get(v.commitmentId);
            _checkVoter(c, v.commitmentId, v.period, v.referee);
            bool outdated = v.revision <= ballots[v.commitmentId][v.period][v.referee].revision;
            if (outdated || c.settled || _votingClosed(c)) continue;
            _recordVote(v.commitmentId, v.period, v.referee, v.kept, v.revision);
        }
    }

    function _recordVote(uint256 id, uint8 period, address referee, bool kept, uint64 revision) private {
        Commitment storage c = _get(id);
        _checkVoter(c, id, period, referee);
        if (c.settled) revert AlreadySettled();
        if (_votingClosed(c)) revert VotingClosed();

        Ballot storage ballot = ballots[id][period][referee];
        Tally storage tally = tallies[id][period];
        Outcome before = _verdict(tally, c.refereeCount);
        if (ballot.revision != 0) {
            if (ballot.kept) --tally.kept;
            else --tally.missed;
        }
        if (kept) ++tally.kept;
        else ++tally.missed;
        ballot.revision = revision;
        ballot.kept = kept;

        Outcome current = _verdict(tally, c.refereeCount);
        if (current != before) {
            if (before == Outcome.Kept) --c.keptPeriods;
            else if (before == Outcome.Broken) --c.missedPeriods;
            if (current == Outcome.Kept) ++c.keptPeriods;
            else if (current == Outcome.Broken) ++c.missedPeriods;
        }

        emit Voted(id, period, referee, kept, revision);
    }

    // ---------------------------------------------------------------- settle

    /// @notice Pays the stake to whoever the rules say. Anyone may call this.
    function settle(uint256 id) external {
        (Commitment storage c, Outcome result) = _close(id);
        address payee = _payee(c, result);
        if (!_send(payee, c.amount)) revert PaymentFailed();
        emit Settled(id, result, payee, c.amount);
    }

    /// @notice Lets the staker send their own returned stake to another address,
    ///         for when their account cannot receive ETH.
    function settleTo(uint256 id, address to) external {
        (Commitment storage c, Outcome result) = _close(id);
        if (msg.sender != c.staker || _payee(c, result) != c.staker) revert NotAllowed();
        if (to == address(0) || to == address(this)) revert InvalidDestination();
        if (!_send(to, c.amount)) revert PaymentFailed();
        emit Settled(id, result, to, c.amount);
    }

    /// @notice Last resort for a broken promise whose destination has refused the
    ///         ETH for 180 days. Tries it once more, then burns the stake.
    function settleUnpayable(uint256 id) external {
        (Commitment storage c, Outcome result) = _close(id);
        address payee = _payee(c, result);
        if (payee == c.staker) revert NotAllowed();
        uint256 availableAt = _votingEndsAt(c) + UNPAYABLE_DELAY;
        if (block.timestamp < availableAt) revert TooEarly(availableAt);
        // Stops a caller from starving the payment of gas to force a burn. A call
        // passes on 63/64 of the gas, and some is left over to pay the burn.
        if (gasleft() < PAYMENT_GAS + PAYMENT_GAS / 32) revert NotEnoughGas();
        if (!_send(payee, c.amount)) {
            payee = BURN_ADDRESS;
            if (!_send(payee, c.amount)) revert PaymentFailed();
        }
        emit Settled(id, result, payee, c.amount);
    }

    /// @dev Only a referee may vote, and only on a period that is over.
    function _checkVoter(Commitment storage c, uint256 id, uint8 period, address referee) private view {
        if (!isReferee[id][referee]) revert NotAReferee();
        if (period >= c.terms.periods) revert InvalidTerms();
        if (block.timestamp < c.startedAt + (uint256(period) + 1) * c.terms.periodLength) revert PeriodNotOver();
    }

    /// @dev Late votes may still settle an open question, but not reopen a closed one.
    function _votingClosed(Commitment storage c) private view returns (bool) {
        return block.timestamp >= _votingEndsAt(c) && _outcome(c) != Outcome.Undecided;
    }

    /// @dev Marks the stake as paid before any ETH moves.
    function _close(uint256 id) private returns (Commitment storage c, Outcome result) {
        c = _get(id);
        if (c.settled) revert AlreadySettled();
        result = _outcome(c);
        uint256 availableAt = _releaseTime(c, result);
        if (block.timestamp < availableAt) revert TooEarly(availableAt);
        c.settled = true;
    }

    /// @dev Ignores returned data, so a payee cannot use it to waste gas.
    function _send(address to, uint256 amount) private returns (bool ok) {
        assembly ("memory-safe") {
            ok := call(gas(), to, amount, 0, 0, 0, 0)
        }
    }

    // ----------------------------------------------------------------- views

    function getCommitment(uint256 id) external view returns (Commitment memory) {
        return _get(id);
    }

    function getReferees(uint256 id) external view returns (address[] memory) {
        return _referees[id];
    }

    /// @notice The result so far. It can change until `votingEndsAt`.
    function outcome(uint256 id) external view returns (Outcome) {
        return _outcome(_get(id));
    }

    function votingEndsAt(uint256 id) external view returns (uint256) {
        return _votingEndsAt(_get(id));
    }

    /// @notice When `settle` will work if no more votes arrive.
    function releaseTime(uint256 id) external view returns (uint256) {
        Commitment storage c = _get(id);
        return _releaseTime(c, _outcome(c));
    }

    /// @notice The hash a referee signs (EIP-712).
    function hashVote(uint256 id, uint8 period, bool kept, uint64 revision) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(VOTE_TYPEHASH, id, period, kept, revision)));
    }

    // ----------------------------------------------------------------- rules

    function _checkTerms(Terms calldata t) private view {
        if (t.periods == 0 || t.periods > MAX_PERIODS) revert InvalidTerms();
        if (t.requiredKept == 0 || t.requiredKept > t.periods) revert InvalidTerms();
        if (t.periodLength < MIN_PERIOD_LENGTH || t.periodLength > MAX_PERIOD_LENGTH) revert InvalidTerms();
        if (t.votingWindow < MIN_VOTING_WINDOW || t.votingWindow > MAX_VOTING_WINDOW) revert InvalidTerms();
        if (t.failureDestination == address(0) || t.failureDestination == address(this)) revert InvalidDestination();
        if (t.failureDestination == msg.sender) {
            if (t.lockDuration < MIN_LOCK || t.lockDuration > MAX_LOCK) revert InvalidTerms();
        } else if (t.lockDuration != 0) {
            revert InvalidTerms();
        }
    }

    function _get(uint256 id) private view returns (Commitment storage c) {
        c = _commitments[id];
        if (c.staker == address(0)) revert UnknownCommitment();
    }

    /// @dev A period is decided by more than half of all referees, not of those who voted.
    function _verdict(Tally storage tally, uint8 refereeCount) private view returns (Outcome) {
        if (uint256(tally.kept) * 2 > refereeCount) return Outcome.Kept;
        if (uint256(tally.missed) * 2 > refereeCount) return Outcome.Broken;
        return Outcome.Undecided;
    }

    function _outcome(Commitment storage c) private view returns (Outcome) {
        if (c.keptPeriods >= c.terms.requiredKept) return Outcome.Kept;
        if (c.missedPeriods > c.terms.periods - c.terms.requiredKept) return Outcome.Broken;
        return Outcome.Undecided;
    }

    function _payee(Commitment storage c, Outcome result) private view returns (address) {
        return result == Outcome.Broken ? c.terms.failureDestination : c.staker;
    }

    function _votingEndsAt(Commitment storage c) private view returns (uint256) {
        return c.startedAt + uint256(c.terms.periods) * c.terms.periodLength + c.terms.votingWindow;
    }

    function _releaseTime(Commitment storage c, Outcome result) private view returns (uint256) {
        uint256 end = _votingEndsAt(c);
        if (result == Outcome.Undecided) return end + UNDECIDED_DELAY;
        if (result == Outcome.Broken) return end + c.terms.lockDuration;
        return end;
    }
}
