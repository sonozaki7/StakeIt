// Runs all of StakeIt on this computer: a chain, the contract, a database and the app.
// No accounts, no keys, no real coins. Start it with: npm run demo
// Add "-- --build" to test the production build instead of the development server.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { privateKeyToAddress } from 'viem/accounts';

const PORT = process.env.PORT || '3000';
const RPC_PORT = process.env.RPC_PORT || '8545';
const RPC = `http://127.0.0.1:${RPC_PORT}`;
// A new account for each run. It deploys the contract and pays the network fees with
// coins from the demo chain. Being new, it also gives each run its own contract address.
const WALLET_KEY = `0x${randomBytes(32).toString('hex')}`;

const children = [];
let stopping = false;
let startedDatabase = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  if (startedDatabase) {
    console.log('\nStopping the database. Your demo data is kept for next time.');
    try {
      execFileSync('supabase', ['stop'], { stdio: 'ignore' });
    } catch {
      console.error('It did not stop. Run: npx supabase stop');
    }
  }
  process.exit(code);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
process.on('SIGHUP', () => stop(0)); // The terminal was closed.
process.on('uncaughtException', (error) => fail(String(error)));
process.on('exit', () => children.forEach((child) => child.kill()));

function fail(message) {
  console.error(`\n${message}\n`);
  stop(1);
}

/** Finds a program on the PATH, or where foundryup installs it. */
function find(name) {
  const local = join(homedir(), '.foundry', 'bin', name);
  for (const candidate of [name, local]) {
    if (candidate === local && !existsSync(local)) continue;
    try {
      execFileSync(candidate, ['--version'], { stdio: 'ignore' });
      return candidate;
    } catch {
      // Try the next place.
    }
  }
  return null;
}

/** Runs a program to the end. Shows its output only if it fails. */
function run(what, command, args, options = {}) {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: 'pipe', ...options });
  } catch (error) {
    return fail(`${what} failed.\n${error.stdout ?? ''}${error.stderr ?? ''}`);
  }
}

function start(name, command, args, options = {}) {
  const child = spawn(command, args, { stdio: 'inherit', ...options });
  child.on('exit', (code) => {
    if (!stopping) fail(`${name} stopped (code ${code}).`);
  });
  children.push(child);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function rpc(method, params = []) {
  const response = await fetch(RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  }).catch(() => null);
  return response?.ok ? (await response.json()).result : null;
}

function supabaseKeys() {
  const output = run('Reading the database keys', 'supabase', ['status', '-o', 'env']);
  return Object.fromEntries([...output.matchAll(/^(\w+)="?([^"\n]*)"?$/gm)].map((match) => [match[1], match[2]]));
}

const anvil = find('anvil');
const forge = find('forge');
if (!anvil || !forge) fail('Foundry is missing. Install it from https://getfoundry.sh and try again.');
if (!find('supabase')) fail('The Supabase CLI is missing. See https://supabase.com/docs/guides/cli');
try {
  execFileSync('docker', ['info'], { stdio: 'ignore' });
} catch {
  fail('Docker is not running. Start it and try again.');
}
if (await rpc('eth_chainId')) fail(`Something is already running on port ${RPC_PORT}. Stop it, or set RPC_PORT.`);

console.log('1/3 Starting a database. The first time, this downloads a few large images.');
try {
  execFileSync('supabase', ['status'], { stdio: 'ignore' }); // It was already running, so leave it running at the end.
} catch {
  startedDatabase = true;
}
run('Starting the database', 'npm', ['run', '-s', 'db:start']);
run('Creating the tables', 'supabase', ['migration', 'up', '--local']);
const keys = supabaseKeys();

console.log('2/3 Starting a chain and deploying the contract.');
start('The chain', anvil, ['--silent', '--port', RPC_PORT, '--block-time', '1']);
for (let i = 0; (await rpc('eth_chainId')) !== '0x7a69'; i++) {
  if (i > 50) fail('The chain did not start.');
  await sleep(200);
}
await rpc('anvil_setBalance', [privateKeyToAddress(WALLET_KEY), '0x21e19e0c9bab2400000']); // 10,000 test ETH
const deployed = run(
  'Deploying the contract',
  forge,
  ['script', 'script/Deploy.s.sol', '--rpc-url', RPC, '--private-key', WALLET_KEY, '--broadcast'],
  { cwd: 'contracts' }
);
const address = deployed.match(/deployed: contract StakeIt (0x[0-9a-fA-F]{40})/)?.[1];
if (!address) fail('Could not deploy the contract.');

const baseUrl = `http://localhost:${PORT}`;
const cronSecret = randomBytes(24).toString('hex');
console.log('3/3 Starting the app.');
const env = {
  ...process.env,
  NEXT_PUBLIC_BASE_URL: baseUrl,
  NEXT_PUBLIC_CHAIN_ID: '31337',
  NEXT_PUBLIC_STAKEIT_ADDRESS: address,
  NEXT_PUBLIC_RPC_URL: RPC,
  NEXT_PUBLIC_DEMO: '1',
  NEXT_PUBLIC_SUPABASE_URL: keys.API_URL,
  SUPABASE_SERVICE_ROLE_KEY: keys.SERVICE_ROLE_KEY,
  RPC_URL: RPC,
  RELAYER_PRIVATE_KEY: WALLET_KEY,
  CRON_SECRET: cronSecret,
};
run('Getting the files of the rep counter', 'npm', ['run', '-s', 'pose']);
const production = process.argv.includes('--build');
if (production) run('Building the app', 'npx', ['next', 'build'], { env });
// Only this computer can open it: the demo has a public test wallet and a clock that anyone could move.
const next = join('node_modules', 'next', 'dist', 'bin', 'next');
start('The app', process.execPath, [next, production ? 'start' : 'dev', '-H', '127.0.0.1', '-p', PORT], { env });

// Next.js builds a page when it is first opened. Do that now, so nobody has to wait later.
const open = (path) => fetch(baseUrl + path).catch(() => null);
for (let i = 0; !(await open('/')); i++) {
  if (i > 100) fail('The app did not start.');
  await sleep(300);
}
const none = '00000000-0000-0000-0000-000000000000';
for (const path of ['/new', `/join/${none}`, `/p/${none}`, `/p/${none}/count`, '/count', `/api/promises/${none}`]) await open(path);
console.log(`\n  StakeIt is ready: ${baseUrl}\n  Press Ctrl+C to stop.\n`);

// Does what a scheduler does for a hosted copy: deliver votes and pay out.
while (!stopping) {
  await sleep(1_000);
  await fetch(`${baseUrl}/api/worker`, { headers: { Authorization: `Bearer ${cronSecret}` } }).catch(() => undefined);
}
