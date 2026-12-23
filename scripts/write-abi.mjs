// Copies the contract's interface into the app. Run after changing the contract.
import { readFileSync, writeFileSync } from 'node:fs';

const { abi } = JSON.parse(readFileSync('contracts/out/StakeIt.sol/StakeIt.json', 'utf8'));
writeFileSync(
  'lib/promise/abi.ts',
  `// Generated from contracts/src/StakeIt.sol by: npm run abi\nexport const stakeItAbi = ${JSON.stringify(abi, null, 2)} as const;\n`
);
