import { test as base, expect } from '@playwright/test';
import { go } from './fixtures';

const T0 = 1_700_000_000;
const song = (start: number, sec: number, tr: string) => ({
  ts: new Date((start + sec) * 1000).toISOString().replace('.000Z', 'Z'),
  ms_played: sec * 1000,
  master_metadata_track_name: tr,
  master_metadata_album_artist_name: 'Test Artist',
  master_metadata_album_album_name: 'Test Album',
  spotify_track_uri: `spotify:track:${tr}`,
  reason_end: sec >= 200 ? 'trackdone' : 'fwdbtn',
  offline_timestamp: start,
});
const lfm = (ts: number, name: string) => ({ artist: { '#text': 'Test Artist' }, name, album: { '#text': 'Test Album' }, image: [], date: { uts: String(ts) } });

base('a Spotify export fills in what Last.fm does not have, and can be changed or removed', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await context.route(/deezer|itunes|fonts\.(googleapis|gstatic)/, (r) => r.abort());
  await context.route(/workers\.dev|audioscrobbler/, (r) => {
    const { pathname, searchParams: q } = new URL(r.request().url());
    const method = q.get('method')?.toLowerCase();
    const json = (body: unknown) => r.fulfill({ json: body, headers: { 'access-control-allow-origin': '*' } });
    if (pathname === '/health') return json({ ok: true, lastfm: true, signIn: true });
    if (method === 'user.getinfo') return json({ user: { name: 'tester', realname: '', playcount: '3', registered: { unixtime: String(T0) }, image: [], url: 'https://www.last.fm/user/tester' } });
    if (method === 'user.getrecenttracks') {
      const track = [lfm(T0 + 9000, 'Last'), lfm(T0 + 1000, 'Cut Short'), lfm(T0, 'First')].filter((t) => Number(t.date.uts) >= Number(q.get('from') ?? 0));
      return json({ recenttracks: { track, '@attr': { totalPages: '1', total: String(track.length), page: '1' } } });
    }
    return r.abort();
  });
  await context.addInitScript(() => {
    if (localStorage.getItem('sw.prefs')) return;
    localStorage.setItem('sw.prefs', JSON.stringify({ lookChosen: true }));
    localStorage.setItem('sw.range', JSON.stringify({ preset: 'all' }));
  });
  await page.goto('/');
  await page.locator('input').first().fill('tester');
  await page.locator('input').first().press('Enter');
  await expect(page.locator('.page')).toContainText(/\d/, { timeout: 30_000 });

  await go(page, '#/settings/data');
  const group = page.locator('.settings-group', { hasText: 'Spotify history' });
  const input = group.locator('input[type=file]');
  await expect(group.getByRole('button', { name: 'Choose file…' })).toBeEnabled({ timeout: 15_000 });
  await input.setInputFiles({ name: 'StreamingHistory_music_0.json', mimeType: 'application/json', buffer: Buffer.from('[]') });
  await expect(group).toContainText('short export');

  const streams = [song(T0 - 90000, 200, 'First'), song(T0 - 80000, 200, 'Cut Short'), song(T0, 200, 'First'), song(T0 + 1000, 20, 'Cut Short'), song(T0 + 3000, 200, 'Missed One')];
  await input.setInputFiles({ name: 'Streaming_History_Audio_2023.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(streams)) });
  await expect(group).toContainText('2 plays, up to');
  await expect(group).toContainText('1 play on Spotify with no scrobble');
  await expect(group).toContainText('1 scrobble cut short');
  await group.locator('.setting-row', { hasText: 'less than half' }).locator('.toggle').click();
  await group.getByRole('button', { name: 'Add to Encore' }).click();
  await expect(group.getByRole('button', { name: 'Use a newer export' })).toBeVisible();
  await expect(group).toContainText('Only on this device');

  // 3 scrobbles + 3 from Spotify - 1 cut short; the downloaded count stays Last.fm's
  await expect(page.locator('.data-stats')).toContainText('3');
  await go(page, '#/history');
  await expect(page.locator('.mm-tag', { hasText: 'Spotify' })).toHaveCount(3);
  await expect(page.locator('.hist-row')).toHaveCount(5);

  await go(page, '#/settings/data');
  page.on('dialog', (d) => void d.accept());
  await group.getByRole('button', { name: 'Remove' }).click();
  await expect(group.getByRole('button', { name: 'Choose file…' })).toBeVisible();
  await go(page, '#/history');
  await expect(page.locator('.hist-row')).toHaveCount(3);
  expect(errors).toEqual([]);
});
