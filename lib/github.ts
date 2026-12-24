/**
 * Public work on GitHub as proof. The browser of whoever looks at a promise asks
 * GitHub itself, so nobody has to trust the StakeIt server for it. No key needed.
 *
 * GitHub sets the time of these events when they arrive. The dates inside commits
 * are not used, because anybody can write any date there.
 */
import { periodName, plural } from './promise/terms';

const API = 'https://api.github.com';
const DAY = 86_400;
/** Of events, GitHub shows at most 3 pages of 100, from the last 30 days. */
const PER_PAGE = 100;
const PAGES = 3;
export const GITHUB_KEEPS_SECONDS = 30 * DAY;

export const GITHUB_NAME = /^(?=.{1,39}$)[a-z\d]+(-[a-z\d]+)*$/i;
const REPO = /^[\w.-]+\/[\w.-]+$/;
const COMMIT = /^[\da-f]{40}([\da-f]{24})?$/;

export interface GithubGoal {
  name: string;
  /** On how many days of every period there has to be work. */
  days: number;
}

export interface Work {
  /** In seconds, like the times of the chain. */
  time: number;
  repo: string;
  what: 'Pushed to' | 'Started a branch in' | 'Opened a pull request in';
  url: string;
}

export interface WorkLog {
  items: Work[];
  /** GitHub shows everything after this time. Before it, work may be missing. */
  since: number;
}

export function daysIn(periodSeconds: number): number {
  return Math.max(1, Math.floor(periodSeconds / DAY));
}

/** The title is locked in on the chain, so the account and the target cannot be changed later. */
export function githubTitle({ name, days }: GithubGoal, periodSeconds: number): string {
  const unit = periodName(periodSeconds);
  const often = daysIn(periodSeconds) === 1 ? `every ${unit}` : `on ${plural(days, 'day')} every ${unit}`;
  return `push code ${often}, as ${name} on GitHub`;
}

/** Whoever can make a public gist with this text owns the account. */
export function accountCode(goalHash: string): string {
  return `stakeit-${goalHash.slice(2, 14)}`;
}

type Loose = Record<string, unknown>;
const isObject = (value: unknown): value is Loose => typeof value === 'object' && value !== null;

/** Everything in an event is written by strangers, so only what looks right is used. */
function readEvent(event: unknown): Work | null {
  if (!isObject(event) || !isObject(event.repo) || !isObject(event.payload)) return null;
  const { payload } = event;
  const repo = event.repo.name;
  const time = Math.floor(Date.parse(String(event.created_at)) / 1000);
  if (typeof repo !== 'string' || !REPO.test(repo) || !Number.isFinite(time)) return null;

  const page = `https://github.com/${repo}`;
  if (event.type === 'PushEvent') {
    const [before, head] = [String(payload.before), String(payload.head)];
    if (!COMMIT.test(head) || /^0+$/.test(head)) return null; // Only zeros: a branch was deleted.
    const url = COMMIT.test(before) && !/^0+$/.test(before) ? `${page}/compare/${before}...${head}` : `${page}/commit/${head}`;
    return { time, repo, what: 'Pushed to', url };
  }
  // The first push to a new branch only shows up as a new branch.
  if (event.type === 'CreateEvent' && payload.ref_type === 'branch' && typeof payload.ref === 'string') {
    return { time, repo, what: 'Started a branch in', url: `${page}/tree/${payload.ref.split('/').map(encodeURIComponent).join('/')}` };
  }
  if (event.type === 'PullRequestEvent' && payload.action === 'opened' && Number.isInteger(payload.number)) {
    return { time, repo, what: 'Opened a pull request in', url: `${page}/pull/${String(payload.number)}` };
  }
  return null;
}

const ASKING: RequestInit = {
  headers: { Accept: 'application/vnd.github+json' },
  // GitHub does not need to know where the question comes from.
  referrerPolicy: 'no-referrer',
  credentials: 'omit',
};

async function ask(path: string): Promise<unknown[]> {
  const response = await fetch(`${API}${path}`, ASKING).catch(() => {
    throw new Error('GitHub did not answer. Try again later.');
  });
  if (response.status === 404) throw new Error('GitHub does not know this account.');
  if (response.status === 403 || response.status === 429) throw new Error('GitHub wants a break. Try again in an hour.');
  if (!response.ok) throw new Error('GitHub has a problem. Try again later.');
  const body: unknown = await response.json();
  if (!Array.isArray(body)) throw new Error('GitHub sent something unexpected.');
  return body;
}

const timeOf = (event: unknown): number => (isObject(event) ? Math.floor(Date.parse(String(event.created_at)) / 1000) : NaN);

/** All public work after `from`, as far as GitHub still shows it. */
export async function fetchWork(name: string, from: number): Promise<WorkLog> {
  const items = new Map<string, Work>();
  let since = Math.floor(Date.now() / 1000) - GITHUB_KEEPS_SECONDS;
  for (let page = 1; page <= PAGES; page++) {
    const events = await ask(`/users/${encodeURIComponent(name)}/events/public?per_page=${PER_PAGE}&page=${page}`);
    for (const event of events) {
      const work = readEvent(event);
      if (work) items.set(isObject(event) ? String(event.id) : work.url, work);
    }
    if (events.length < PER_PAGE) break;
    const oldest = Math.min(...events.map(timeOf).filter(Number.isFinite));
    if (oldest <= from || page === PAGES) {
      since = Math.max(since, oldest);
      break;
    }
  }
  return { items: [...items.values()].sort((a, b) => b.time - a.time), since };
}

/** The name as GitHub writes it. If GitHub cannot say, the name stays as it was typed. */
export async function findAccount(name: string): Promise<string> {
  if (!GITHUB_NAME.test(name)) throw new Error('GitHub names have only letters, numbers and single hyphens.');
  const response = await fetch(`${API}/users/${name}`, ASKING).catch(() => null);
  if (response?.status === 404) throw new Error(`GitHub does not know “${name}”. Check the name.`);
  const body: unknown = response?.ok ? await response.json().catch(() => null) : null;
  return isObject(body) && typeof body.login === 'string' && GITHUB_NAME.test(body.login) ? body.login : name;
}

/** True if the owner put the code of this promise in one of the 300 newest public gists of the account. */
export async function ownsAccount(name: string, goalHash: string): Promise<boolean> {
  const code = accountCode(goalHash);
  for (let page = 1; page <= PAGES; page++) {
    const gists = await ask(`/users/${encodeURIComponent(name)}/gists?per_page=${PER_PAGE}&page=${page}`);
    if (gists.some((gist) => isObject(gist) && typeof gist.description === 'string' && gist.description.includes(code))) return true;
    if (gists.length < PER_PAGE) break;
  }
  return false;
}

/** The work of one period, split into days of 24 hours from the moment the period starts. */
export function workByDay(items: Work[], periodStart: number, periodSeconds: number): Work[][] {
  const days: Work[][] = Array.from({ length: daysIn(periodSeconds) }, () => []);
  for (const item of items) {
    const after = item.time - periodStart;
    if (after < 0 || after >= periodSeconds) continue;
    days[Math.min(days.length - 1, Math.floor(after / DAY))].push(item);
  }
  return days;
}
