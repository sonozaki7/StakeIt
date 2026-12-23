// Whole promises from start to finish, in real browsers, on the local demo.
// Each person gets a separate browser, so nobody shares a key by accident.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { createPublicClient, http } from 'viem';

const PHOTO = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const BURN = '0x000000000000000000000000000000000000dEaD';
const STAKE = 1_000_000_000_000_000n; // 0.001
const chain = createPublicClient({ transport: http(`http://127.0.0.1:${process.env.RPC_PORT ?? '8545'}`) });

async function makePromise(page: Page, title: string, weeks: number, slips: number): Promise<void> {
  await page.goto('/new');
  await page.getByLabel('I promise to').fill(title);
  await page.getByLabel('My name, as my friends know me').fill('Mina');
  await page.getByLabel('How many weeks?').fill(String(weeks));
  await page.getByLabel('How many may you miss?').fill(String(slips));
  await page.getByRole('button', { name: 'Next: invite judges' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
}

async function join(browser: Browser, owner: Page, name: string): Promise<Page> {
  const link = await owner.getByLabel('Invite link').inputValue();
  const page = await (await browser.newContext()).newPage();
  await page.goto(link);
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'I will be a judge' }).click();
  await expect(page.getByRole('heading', { name: 'You are a judge' })).toBeVisible();
  await expect(owner.getByRole('listitem').filter({ hasText: name })).toBeVisible();
  return page;
}

async function lock(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Lock 0.001 test ETH' }).click();
  await expect(page.getByText(/This is week 1 of/)).toBeVisible();
}

const skip = (page: Page, name: string | RegExp): Promise<void> => page.getByRole('button', { name }).click();

async function vote(page: Page, week: number, kept: boolean): Promise<void> {
  const group = page.getByRole('group', { name: `Your vote for week ${week}` });
  await group.getByRole('button', { name: kept ? 'Yes, kept' : 'No, missed' }).click();
  await expect(group.getByText(`You said ${kept ? 'kept' : 'missed'}`)).toBeVisible();
}

test('a kept promise brings the whole stake back', async ({ page, browser }) => {
  await makePromise(page, 'run three times a week', 2, 0);
  const ana = await join(browser, page, 'Ana');
  const ben = await join(browser, page, 'Ben');
  await lock(page);

  await page.getByLabel('Show your friends what you did').fill('Ran 5 km before work.');
  await page.getByLabel('Add a photo').setInputFiles({ name: 'run.png', mimeType: 'image/png', buffer: PHOTO });
  await page.getByRole('button', { name: 'Add proof' }).click();
  await expect(ana.getByText('Ran 5 km before work.')).toBeVisible();
  await expect(ana.locator('figure img')).toHaveJSProperty('naturalWidth', 1);

  await skip(page, 'Skip to the end of week 1');
  await vote(ana, 1, false);
  await vote(ben, 1, true);
  // Friends can change their minds until voting closes.
  await vote(ana, 1, true);
  await expect(page.getByText('week 1: kept')).toBeAttached();

  await skip(page, 'Skip to the end of week 2');
  await vote(ana, 2, true);
  await vote(ben, 2, true);
  await expect(page.getByText('week 2: kept')).toBeAttached();

  await skip(page, 'Skip to the end of voting');
  await expect(page.getByText('Mina kept the promise. The whole stake went back.')).toBeVisible();
});

test('a broken promise burns the stake', async ({ page, browser }) => {
  const before = await chain.getBalance({ address: BURN });
  await makePromise(page, 'write every morning', 2, 0);
  const ana = await join(browser, page, 'Ana');
  await lock(page);
  await skip(page, 'Skip to the end of week 1');
  await vote(ana, 1, false);
  await skip(page, 'Skip to the end of week 2');
  await skip(page, 'Skip to the end of voting');
  await expect(page.getByText('Mina broke the promise. The stake is burned.')).toBeVisible();
  expect((await chain.getBalance({ address: BURN })) - before).toBe(STAKE);
});

test('silent friends never cost the stake', async ({ page, browser }) => {
  await makePromise(page, 'call home every Sunday', 1, 0);
  await join(browser, page, 'Ana');
  await lock(page);
  await skip(page, 'Skip to the end of week 1');
  await skip(page, 'Skip to the end of voting');
  await expect(page.getByText(/If they stay silent, the stake goes back/)).toBeVisible();
  await skip(page, /^Skip \d+ days$/);
  await expect(page.getByText('There were not enough votes to decide, so the whole stake went back.')).toBeVisible();
});

test('a private link moves a vote to another device, and strangers cannot vote', async ({ page, browser }) => {
  await makePromise(page, 'swim twice a week', 1, 0);
  const ana = await join(browser, page, 'Ana');
  await lock(page);
  await skip(page, 'Skip to the end of week 1');

  const key = await ana.evaluate(() => Object.entries(localStorage).find(([name]) => name.startsWith('stakeit:judge:'))?.[1]);
  const path = new URL(page.url()).pathname;
  const phone = await (await browser.newContext({ viewport: { width: 375, height: 700 } })).newPage();
  await phone.goto(`${path}#judge=${key}`);
  await vote(phone, 1, true);
  expect(phone.url()).not.toContain('judge=');

  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto(path);
  await expect(stranger.getByText('says kept')).toBeVisible();
  await expect(stranger.getByRole('button', { name: /kept|missed|Lock|Add proof/ })).toHaveCount(0);
});
