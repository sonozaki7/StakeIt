// A promise about public work on GitHub. GitHub itself is played by this test.
import { expect, test, type BrowserContext } from '@playwright/test';

const DAY = 86_400;
const [OLD, NEW] = ['a'.repeat(40), 'b'.repeat(40)];

test('friends see public work straight from GitHub, and still decide themselves', async ({ page, context, browser, request }) => {
  let id = '';
  let gist = '';
  let busy = true;
  const asked: string[] = [];
  const playGithub = (on: BrowserContext): Promise<unknown> =>
    on.route('https://api.github.com/**', async (route) => {
      const { pathname } = new URL(route.request().url());
      asked.push(pathname);
      expect(route.request().headers().referer).toBeUndefined();
      const answer = (json: unknown, status = 200): Promise<void> =>
        route.fulfill({ status, json, headers: { 'access-control-allow-origin': '*' } });
      if (pathname === '/users/nobody') return answer({}, 404);
      if (pathname === '/users/mina-codes') return answer({ login: 'Mina-Codes' });
      if (pathname === '/users/Mina-Codes/gists' && busy) return answer({}, 403);
      if (pathname === '/users/Mina-Codes/gists') return answer(gist ? [{ description: gist }] : []);
      if (pathname !== '/users/Mina-Codes/events/public') return answer({}, 500);
      const { promise } = await (await request.get(`/api/promises/${id}`)).json();
      const push = (day: number, repo: string): object => ({
        id: `${day}${repo}`,
        type: 'PushEvent',
        repo: { name: repo },
        payload: { before: OLD, head: NEW },
        created_at: new Date((promise.chain.startedAt + day * DAY + 60) * 1000).toISOString(),
      });
      return answer([push(8, 'mina/later'), push(2, 'mina/book'), push(0, 'mina/book'), push(0, 'mina/site')]);
    });
  await playGithub(context);

  await page.goto('/new');
  await page.getByRole('radio', { name: /^code/i }).check();
  await page.getByLabel('My name on GitHub').fill('nobody');
  await page.getByLabel('On how many days every week?').fill('3');
  await page.getByLabel('My name, as my friends know me').fill('Mina');
  await page.getByLabel('How many weeks?').fill('2');
  await page.getByRole('button', { name: 'Next: invite judges' }).click();
  await expect(page.getByText('GitHub does not know “nobody”.')).toBeVisible();
  await page.getByLabel('My name on GitHub').fill('mina-codes');
  await page.getByRole('button', { name: 'Next: invite judges' }).click();
  await expect(page.getByRole('heading', { name: 'push code on 3 days every week, as Mina-Codes on GitHub' })).toBeVisible();
  id = page.url().split('/').pop() as string;

  // The owner shows whose account it is. The code is there even when GitHub does not answer.
  const code = page.getByText(/^stakeit-[\da-f]{12}$/);
  await expect(page.getByText('may or may not belong to Mina. GitHub wants a break.')).toBeVisible();
  await expect(code).toBeVisible();
  busy = false;
  await page.reload();
  await expect(page.getByText('has not been shown to belong to Mina yet')).toBeVisible();
  gist = (await code.textContent()) as string;

  const friend = await browser.newContext();
  await playGithub(friend);
  const ana = await friend.newPage();
  await ana.goto(await page.getByLabel('Invite link').inputValue());
  await ana.getByLabel('Your name').fill('Ana');
  await ana.getByRole('button', { name: 'I will be a judge' }).click();
  await expect(ana.getByText('belongs to Mina. A gist on that account shows it.')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Ana' })).toBeVisible();
  await page.getByRole('button', { name: 'Lock 0.001 test ETH' }).click();

  await expect(ana.getByText('2 of 3 days with public work')).toBeVisible();
  await expect(ana.getByRole('link', { name: 'mina/book' }).first()).toHaveAttribute('href', `https://github.com/mina/book/compare/${OLD}...${NEW}`);
  await expect(ana.getByText('mina/later')).toHaveCount(0);
  await expect(ana.getByText('A push can be empty, or made by a program')).toBeVisible();

  // Only two of three days, but Ana knows that Mina was ill. The number decides nothing.
  await page.getByRole('button', { name: 'Skip to the end of week 1' }).click();
  await ana.getByRole('button', { name: 'Yes, kept' }).click();
  await expect(ana.getByText('You said kept')).toBeVisible();
  await expect(ana.getByText('1 of 3 days with public work')).toBeVisible();
  expect(asked.filter((path) => path.includes(id))).toEqual([]);
});

test('a GitHub promise has to make sense', async ({ request }) => {
  const send = async (github: unknown, more: object = {}): Promise<number> =>
    (
      await request.post('/api/promises', {
        data: {
          ownerName: 'Mina', title: 'push nothing', github, periodSeconds: 7 * DAY, votingSeconds: 3 * DAY, periods: 1,
          requiredKept: 1, failureKind: 'burn', stakeEth: '0.001', ...more,
        },
      })
    ).status();
  expect(await send({ name: 'mina', days: 7 })).toBe(201);
  for (const github of [{ name: 'mina' }, { name: 'mina', days: 8 }, { name: 'mina', days: 0 }, { name: '../mina', days: 1 }, 'mina']) {
    expect(await send(github)).toBe(400);
  }
  expect(await send({ name: 'mina', days: 2 }, { periodSeconds: DAY })).toBe(400);
  expect(await send({ name: 'mina', days: 1 }, { exercise: 'squat', repsTarget: 5 })).toBe(400);
});
