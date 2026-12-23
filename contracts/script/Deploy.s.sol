// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {StakeIt} from "../src/StakeIt.sol";

/// Deploys to a local chain or Base Sepolia only. The contract is not audited.
contract Deploy is Script {
    function run() external returns (StakeIt deployed) {
        require(block.chainid == 31337 || block.chainid == 84532, "test networks only");
        vm.startBroadcast();
        deployed = new StakeIt(vm.envOr("MAX_STAKE_WEI", uint256(0.05 ether)));
        vm.stopBroadcast();
    }
}
