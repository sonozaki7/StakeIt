import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountCode, daysIn, fetchWork, findAccount, GITHUB_NAME, githubTitle, ownsAccount, workByDay, type Work } from '@/lib/github';

const DAY = 86_400;
const NOW = Math.floor(Date.now() / 1000);
const [OLD, NEW] = ['a'.repeat(40), 'b'.repeat(40)];

let id = 0;
const event = (type: string, payload: object, time = NOW, repo = 'mina/book'): object => ({
  id: String(++id), type, payload, repo: { name: repo }, created_at: new Date(time * 1000).toISOString(),
});
const push = (time = NOW, more: object = {}): object => event('PushEvent', { before: OLD, head: NEW, ...more }, time);

/** Answers with these pages, and remembers what was asked. */
function github(pages: unknown[], status = 200): { asked: string[]; options: RequestInit[] } {
  const seen = { asked: [] as string[], options: [] as RequestInit[] };
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    seen.asked.push(url);
    seen.options.push(options);
    return new Response(JSON.stringify(pages[Number(new URL(url).searchParams.get('page') ?? 1) - 1] ?? []), { status });
  });
  return seen;
}
afterEach(() => vi.unstubAllGlobals());

describe('the title', () => {
  it('says the account, the days and the rhythm', () => {
    expect(githubTitle({ name: 'mina', days: 4 }, 7 * DAY)).toBe('push code on 4 days every week, as mina on GitHub');
    expect(githubTitle({ name: 'mina', days: 1 }, 7 * DAY)).toBe('push code on 1 day every week, as mina on GitHub');
    expect(githubTitle({ name: 'mina', days: 1 }, DAY)).toBe('push code every day, as mina on GitHub');
    expect([120, DAY, 7 * DAY].map(daysIn)).toEqual([1, 1, 7]);
  });

  it('takes only names that GitHub allows', () => {
    for (const name of ['a', 'Mina-2', 'x'.repeat(39)]) expect(name).toMatch(GITHUB_NAME);
    for (const name of ['', '-a', 'a-', 'a--b', 'a/b', 'a b', '../x', 'a?b', 'é', 'x'.repeat(40)]) expect(name).not.toMatch(GITHUB_NAME);
  });
});

describe('public work', () => {
  it('knows pushes, new branches and new pull requests, and nothing else', async () => {
    github([[
      push(NOW - 1),
      push(NOW - 2, { before: '0'.repeat(40) }),
      event('CreateEvent', { ref_type: 'branch', ref: 'fix/a b' }, NOW - 3),
      event('PullRequestEvent', { action: 'opened', number: 7 }, NOW - 4),
      event('PullRequestEvent', { action: 'closed', number: 7 }),
      event('CreateEvent', { ref_type: 'tag', ref: 'v1' }),
      event('WatchEvent', { action: 'started' }),
      event('IssueCommentEvent', {}),
    ]]);
    expect((await fetchWork('mina', NOW - DAY)).items.map(({ url }) => url)).toEqual([
      `https://github.com/mina/book/compare/${OLD}...${NEW}`,
      `https://github.com/mina/book/commit/${NEW}`,
      'https://github.com/mina/book/tree/fix/a%20b',
      'https://github.com/mina/book/pull/7',
    ]);
  });

  it('ignores events that do not look right', async () => {
    github([[
      null, 7, {}, { type: 'PushEvent' },
      push(NOW, { head: 'javascript:alert(1)' }),
      push(NOW, { head: '0'.repeat(40) }),
      event('PushEvent', { before: OLD, head: NEW }, NOW, 'mina/book/../../evil'),
      { ...push(), created_at: 'yesterday' },
      event('PullRequestEvent', { action: 'opened', number: '7/../..' }),
    ]]);
    expect((await fetchWork('mina', NOW - DAY)).items).toEqual([]);
  });

  it('stops asking as soon as it has seen the start of the promise', async () => {
    const page = (from: number): object[] => Array.from({ length: 100 }, (_, i) => push(from - i * 60));
    const seen = github([page(NOW), page(NOW - 6_000), page(NOW - 12_000)]);
    const { items, since } = await fetchWork('mina', NOW - 7_000);
    expect(seen.asked).toHaveLength(2);
    expect(items).toHaveLength(200);
    expect(since).toBe(NOW - 6_000 - 99 * 60);
  });

  it('says from when on it is complete', async () => {
    github([[push()]]);
    expect((await fetchWork('mina', 0)).since).toBeCloseTo(NOW - 30 * DAY, -1);
    // Very busy accounts: GitHub stops after 300.
    const page = (from: number): object[] => Array.from({ length: 100 }, (_, i) => push(from - i * 60));
    const seen = github([page(NOW), page(NOW - 6_000), page(NOW - 12_000)]);
    expect((await fetchWork('mina', 0)).since).toBe(NOW - 12_000 - 99 * 60);
    expect(seen.asked).toHaveLength(3);
  });

  it('does not tell GitHub which promise is looked at', async () => {
    const seen = github([[]]);
    await fetchWork('mina', 0);
    expect(seen.asked).toEqual(['https://api.github.com/users/mina/events/public?per_page=100&page=1']);
    expect(seen.options[0]).toMatchObject({ referrerPolicy: 'no-referrer', credentials: 'omit' });
  });

  it.each([[404, 'does not know'], [403, 'wants a break'], [429, 'wants a break'], [500, 'has a problem']])('explains %i', async (status, text) => {
    github([[]], status);
    await expect(fetchWork('mina', 0)).rejects.toThrow(text);
  });
});

describe('days', () => {
  const at = (time: number): Work => ({ time, repo: 'a/b', what: 'Pushed to', url: 'https://github.com/a/b' });

  it('start at the moment the period starts, and only this period counts', () => {
    const start = 1_000_000;
    const times = [start - 1, start, start + DAY - 1, start + DAY, start + 7 * DAY - 1, start + 7 * DAY];
    expect(workByDay(times.map(at), start, 7 * DAY).map((day) => day.length)).toEqual([2, 1, 0, 0, 0, 0, 1]);
  });

  it('work for promises that last a day or a practice round', () => {
    expect(workByDay([at(5), at(119), at(120)], 0, 120).map((day) => day.length)).toEqual([2]);
    expect(workByDay([at(5), at(DAY)], 0, DAY).map((day) => day.length)).toEqual([1]);
  });
});

describe('whose account it is', () => {
  const hash = `0x${'1234567890abcdef'.repeat(4)}`;

  it('is shown by a gist with the code of this promise', async () => {
    expect(accountCode(hash)).toBe('stakeit-1234567890ab');
    github([[{ description: null }, { description: 'My promise: stakeit-1234567890ab' }]]);
    expect(await ownsAccount('mina', hash)).toBe(true);
    github([[{ description: 'stakeit-ffffffffffff' }, null, 'stakeit-1234567890ab']]);
    expect(await ownsAccount('mina', hash)).toBe(false);
  });

  it('is also found behind 100 newer gists, and the search ends', async () => {
    const others = Array.from({ length: 100 }, () => ({ description: 'notes' }));
    const seen = github([others, [{ description: 'stakeit-1234567890ab' }]]);
    expect(await ownsAccount('mina', hash)).toBe(true);
    expect(seen.asked).toHaveLength(2);
    const busy = github([others, others, others, others]);
    expect(await ownsAccount('mina', hash)).toBe(false);
    expect(busy.asked).toHaveLength(3);
  });

  it('uses the spelling of GitHub, and does not depend on GitHub', async () => {
    vi.stubGlobal('fetch', async () => new Response('{"login":"Mina"}'));
    expect(await findAccount('mina')).toBe('Mina');
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 403 }));
    expect(await findAccount('mina')).toBe('mina');
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }));
    await expect(findAccount('mina')).rejects.toThrow('does not know “mina”');
    await expect(findAccount('../users')).rejects.toThrow('only letters');
  });
});
