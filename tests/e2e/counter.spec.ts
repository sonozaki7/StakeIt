// The rep counter with a fake camera. It plays a real video of two squats, again and again.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/**
 * The fake camera plays at double speed, which is too fast to follow for a computer without a graphics card. So every
 * picture is shown twice, and the two squats take 7 seconds.
 */
function slowVideo(): string {
  const video = readFileSync(path.join(__dirname, '../fixtures/video/two-squats.mjpeg'));
  const starts: number[] = [];
  for (let at = video.indexOf('ffd8ff', 0, 'hex'); at >= 0; at = video.indexOf('ffd8ff', at + 3, 'hex')) starts.push(at);
  const pictures = starts.map((start, i) => video.subarray(start, starts[i + 1]));
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'stakeit-')), 'camera.mjpeg');
  writeFileSync(file, Buffer.concat(pictures.flatMap((picture) => [picture, picture])));
  return file;
}

test.use({
  permissions: ['camera'],
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${slowVideo()}`],
  },
});

// Finding joints without a graphics card is slow.
test.describe.configure({ timeout: 240_000 });

async function countSquats(page: Page, atLeast: number): Promise<number> {
  await page.getByRole('button', { name: 'Turn on the camera' }).click();
  await page.getByRole('button', { name: 'Start in 3 seconds' }).click();
  const reps = page.getByTestId('reps');
  await expect.poll(async () => Number(await reps.textContent()), { timeout: 100_000 }).toBeGreaterThanOrEqual(atLeast);
  await page.getByRole('button', { name: 'Finish' }).click();
  const title = page.getByRole('heading', { name: /^\d+ squats?$/ });
  await expect(title).toBeVisible();
  return parseInt((await title.textContent()) as string, 10);
}

test('counts real squats, and nothing leaves the site', async ({ page, baseURL }) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(request.url()));
  await page.goto('/count');
  const reps = await countSquats(page, 3);
  // Two squats in 7 seconds.
  const seconds = Number((await page.getByText(/^in \d+ seconds?$/).textContent())?.match(/\d+/)?.[0]);
  expect(reps).toBeLessThanOrEqual(Math.ceil(seconds / 3.5) + 1);
  await expect(page.getByText('This was practice. Nothing was saved or sent.')).toBeVisible();

  const elsewhere = asked.filter((url) => !/^(blob|data):/.test(url) && new URL(url).origin !== new URL(baseURL as string).origin);
  expect(elsewhere).toEqual([]);
  // Even code that tries to send something to another site cannot.
  const blocked = await page.evaluate(() =>
    fetch('https://example.com', { method: 'POST', body: 'picture', mode: 'no-cors' }).then(
      () => false,
      () => true
    )
  );
  expect(blocked).toBe(true);
});

test('one set makes one recording, also on a phone that is slow to save it', async ({ page }) => {
  await page.addInitScript(() => {
    const Real = window.MediaRecorder;
    const made = { count: 0 };
    Object.assign(window, { made });
    window.MediaRecorder = class extends Real {
      constructor(...given: ConstructorParameters<typeof MediaRecorder>) {
        super(...given);
        made.count += 1;
      }
      stop(): void {
        setTimeout(() => super.stop(), 1500);
      }
    };
  });
  await page.goto('/count');
  await countSquats(page, 1);
  expect(await page.evaluate(() => (window as unknown as { made: { count: number } }).made.count)).toBe(1);
});

test('a phone call that takes the camera away does not lose the set', async ({ page }) => {
  await page.goto('/count');
  await page.getByRole('button', { name: 'Turn on the camera' }).click();
  await page.getByRole('button', { name: 'Start in 3 seconds' }).click();
  await expect.poll(async () => Number(await page.getByTestId('reps').textContent()), { timeout: 100_000 }).toBeGreaterThanOrEqual(1);
  await page.locator('video').first().evaluate((video: HTMLVideoElement) => {
    const [track] = (video.srcObject as MediaStream).getVideoTracks();
    track.stop();
    track.dispatchEvent(new Event('ended'));
  });
  await expect(page.getByRole('heading', { name: /^\d+ squats?$/ })).toBeVisible();
});

test('a counted set reaches the judges, with only what the owner chose to show', async ({ page, browser }) => {
  await page.goto('/new');
  await page.getByRole('radio', { name: /^squats/i }).check();
  await page.getByLabel('How many squats every week?').fill('4');
  await page.getByLabel('My name, as my friends know me').fill('Mina');
  await page.getByLabel('How many weeks?').fill('1');
  await page.getByRole('button', { name: 'Next: invite judges' }).click();
  await expect(page.getByRole('heading', { name: 'do 4 squats every week' })).toBeVisible();

  const link = await page.getByLabel('Invite link').inputValue();
  const ana = await (await browser.newContext()).newPage();
  await ana.goto(link);
  await ana.getByLabel('Your name').fill('Ana');
  await ana.getByRole('button', { name: 'I will be a judge' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Ana' })).toBeVisible();
  await page.getByRole('button', { name: 'Lock 0.001 test ETH' }).click();

  let total = 0;
  for (const [show, element] of [
    ['Only the number', null],
    ['The number and a few pictures', 'figure img'],
    ['The number and a clip', 'figure video'],
  ] as const) {
    await page.getByRole('link', { name: 'Count my squats' }).click();
    total += await countSquats(page, 1);
    await page.getByRole('radio', { name: show }).check();
    await page.getByRole('button', { name: 'Show my friends' }).click();
    await expect(ana.getByText(`${total} of 4 squats`)).toBeVisible();
    await expect(ana.locator('figure img, figure video')).toHaveCount({ null: 0, 'figure img': 1, 'figure video': 2 }[String(element)] as number);
    if (element === 'figure img') await expect.poll(() => ana.locator(element).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(100);
    if (element === 'figure video') await expect.poll(() => ana.locator(element).evaluate((video: HTMLVideoElement) => video.videoWidth)).toBeGreaterThan(100);
  }
  await expect(ana.getByText('A camera can be fooled')).toBeVisible();

  // Counting never decides anything. That is up to the judge.
  await page.getByRole('button', { name: 'Skip to the end of week 1' }).click();
  await ana.getByRole('button', { name: 'No, missed' }).click();
  await expect(ana.getByText('You said missed')).toBeVisible();
});
