import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { chromium, type Browser, type Locator, type Page } from 'playwright';
import { startVite, type ViteServer } from './vite';
import { K } from '../web/src/glass/palette';

// The views, in real Chromium, against the emulated scans (?demo=<fixture> replays a recorded
// event stream with short delays, so the live behaviour is deterministic and offline).

let vite: ViteServer;
let browser: Browser;

async function open(path: string, viewport = { width: 1440, height: 900 }, locale = 'en-US'): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport, locale });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(vite.url + path);
  return { page, errors };
}

/** Waits until the locator's first match is visible and carries the text (Arwes keeps entering nodes hidden). */
async function see(locator: Locator, text?: string | RegExp, timeout = 10000): Promise<void> {
  const target = text === undefined ? locator.first() : locator.filter({ hasText: text }).first();
  await target.waitFor({ state: 'visible', timeout });
}

const exact = (s: string) => new RegExp(`^\\s*${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`);

beforeAll(async () => {
  vite = await startVite();
  browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
});
afterAll(async () => {
  await browser?.close();
  vite?.stop();
});

describe('view 1: entry', () => {
  test('the question, one field, one button; nothing starts without a valid host', async () => {
    const { page, errors } = await open('/');
    await see(page.getByRole('heading', { level: 1 }), exact('Are you quantum ready?'));
    // The top bar: the name with "By Manteiga Foundation" small under it; Source, How we score, API, each with an icon.
    await see(page.getByTestId('byline'), exact('By Manteiga Foundation'));
    expect(await page.getByTestId('byline').getAttribute('href')).toBe('https://manteiga.org');
    const nav = page.getByRole('navigation', { name: 'Site' });
    expect(await nav.getByRole('link').allTextContents()).toEqual(['Source', 'How we score', 'Studies', 'API']);
    expect(await nav.locator('a svg').count()).toBe(4);
    expect(await nav.getByRole('link', { name: 'Studies' }).getAttribute('href')).toBe('/studies');
    expect(await nav.getByRole('link', { name: 'API' }).getAttribute('href')).toBe('/api');
    expect(await page.getByRole('contentinfo').getByRole('link', { name: 'Manteiga Foundation' }).getAttribute('href')).toBe('https://manteiga.org');
    // Below the field: the questions people ask, answered in a list, the certificate one first.
    await see(page.getByRole('heading', { name: 'Questions' }));
    const questions = page.getByTestId('faq-question');
    expect(await questions.count()).toBeGreaterThanOrEqual(6);
    await see(questions.first(), /certificate/i);
    await see(page.getByTestId('faq'), /harvest now, decrypt later/i);
    await see(page.getByTestId('faq'), /--private/);
    const field = page.getByRole('textbox', { name: 'Host' });
    await see(field);
    await see(page.getByRole('button', { name: 'Test' }));
    await field.fill('not a host');
    await page.getByRole('button', { name: 'Test' }).click();
    await see(page.getByRole('alert'), /not a valid host name/);
    expect(page.url()).toBe(vite.url + '/');
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('the page carries the words a search engine and a link preview need', async () => {
    const { page } = await open('/');
    expect(await page.title()).toContain('Quantum Ready Labs');
    expect(await page.locator('meta[name="description"]').getAttribute('content')).toBeTruthy();
    expect(await page.locator('meta[property="og:title"]').getAttribute('content')).toContain('Quantum Ready');
    expect(await page.locator('meta[property="og:image"]').getAttribute('content')).toBeTruthy();
    await see(page.getByText(/opens a TLS connection to the host you enter/i));
    await page.context().close();
  });
});

describe('view 2: the live report', () => {
  test('Enter starts the scan; the ring climbs from worse to better and lands on the stage word', async () => {
    const { page, errors } = await open('/?demo=protected');
    const field = page.getByRole('textbox', { name: 'Host' });
    await see(field);
    await field.fill('protected.example');
    await field.press('Enter');
    await see(page.getByTestId('ring'));
    const words: string[] = [];
    for (let i = 0; i < 80; i++) {
      const w = ((await page.getByTestId('stage-word').textContent()) ?? '').trim();
      if (w && words.at(-1) !== w) words.push(w);
      if (w === 'PROTECTED') break;
      await page.waitForTimeout(50);
    }
    expect(words.at(-1)).toBe('PROTECTED');
    expect(words[0]).not.toBe('PROTECTED');
    await see(page.getByTestId('score'), exact('85'));
    await see(page.getByRole('heading', { level: 1 }), exact('Quantum ready'));
    await see(page.getByTestId('verdict'), /protected against future quantum decryption/);
    await see(page.getByTestId('next-step'), /Retire RSA key transport/);
    await see(page.getByRole('heading', { name: 'Recommendations' }));
    await see(page.getByRole('heading', { name: 'Technical details' }));
    // The chain arrives with the result, one tick after the 'done' that showed the button.
    await see(page.getByRole('button', { name: 'Download report' }));
    await page.getByTestId('chain-link').first().waitFor({ state: 'attached' });
    expect(await page.getByTestId('probe-row').count()).toBe(14);
    expect(await page.getByTestId('chain-link').count()).toBe(4);
    // The PDF is prepared while the dialog is open, with a visible progress state (the renderer can
    // take seconds when cold); the download itself is a blob, so the tab never navigates away.
    await page.route('**/api/report/*.pdf', async (route) => {
      await new Promise((r) => setTimeout(r, 1200));
      await route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'content-disposition': 'attachment; filename="quantum-readiness-protected.example.pdf"' }, body: '%PDF-1.4 fake' });
    });
    await page.getByRole('button', { name: 'Download report' }).click();
    await see(page.getByRole('dialog'), /five-page PDF/);
    await see(page.getByTestId('pdf-progress'), /Preparing/);
    expect(await page.getByTestId('download-only').isDisabled()).toBe(true);
    await see(page.getByTestId('download-only'), exact('Download PDF'), 15000);
    expect(await page.getByTestId('download-only').isDisabled()).toBe(false);
    await see(page.getByTestId('pdf-progress'), /ready/i);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-only').click()]);
    expect(download.suggestedFilename()).toBe('quantum-readiness-protected.example.pdf');
    expect(page.url()).toContain('/scan?host=protected.example'); // the tab stayed on the report
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('an exposed host reads "Not yet quantum ready" with the TLS 1.3 step', async () => {
    const { page } = await open('/?demo=exposed');
    const field = page.getByRole('textbox', { name: 'Host' });
    await see(field);
    await field.fill('exposed.example:1012');
    await page.getByRole('button', { name: 'Test' }).click();
    await see(page.getByTestId('stage-word'), exact('EXPOSED'));
    await see(page.getByRole('heading', { level: 1 }), exact('Not yet quantum ready'));
    await see(page.getByTestId('next-step'), /Enable TLS 1.3/);
    await see(page.getByTestId('certificate-card'), /cannot yet be made/i);
    await page.context().close();
  });

  test('on a phone the ring sits above the summary and nothing overflows sideways', async () => {
    const { page } = await open('/?demo=at-risk', { width: 390, height: 844 });
    const field = page.getByRole('textbox', { name: 'Host' });
    await see(field);
    await field.fill('at-risk.example');
    await field.press('Enter');
    await see(page.getByTestId('stage-word'), exact('AT RISK'));
    await see(page.getByTestId('score'), exact('49'));
    const ring = await page.getByTestId('ring').boundingBox();
    const summary = await page.getByTestId('summary').boundingBox();
    expect(ring!.y + ring!.height).toBeLessThanOrEqual(summary!.y + 1);
    const overflow = await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    expect(overflow).toBeLessThanOrEqual(0);
    await page.context().close();
  });

  test('a shared result opens finished, with the call to action to check another host', async () => {
    const { page, errors } = await open('/r/demo-protected');
    await see(page.getByTestId('stage-word'), exact('PROTECTED'));
    await see(page.getByRole('link', { name: /check your own host/i }));
    expect(errors).toEqual([]);
    await page.context().close();
  });
});

describe('the whole-organization report: the step after a result', () => {
  // A live scan, answered by the edge's stream from a recorded host (no demo flag: the request is posted).
  const SCAN_ID = 'AbCdEfGhIjKl';
  async function liveScan(page: Page): Promise<void> {
    const fixture = (await Bun.file('web/src/fixtures/at-risk.json').json()) as { events: unknown[]; result: unknown };
    const lines = [...fixture.events, { type: 'result', result: fixture.result }, { type: 'saved', id: SCAN_ID }].map((e) => JSON.stringify(e)).join('\n') + '\n';
    await page.route('**/api/scan', (route) => route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: lines }));
    await page.route('**/api/visit', (route) => route.fulfill({ status: 204 }));
  }

  test('under a finished result: one field for a work email; the request carries the host, the result, the language and the ad that brought the visit', async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await liveScan(page);
    const posted: Record<string, unknown>[] = [];
    await page.route('**/api/org-request', async (route) => {
      posted.push(route.request().postDataJSON());
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    });
    await page.goto(`${vite.url}/scan?host=at-risk.example&utm_source=google&utm_medium=cpc&utm_campaign=qrl-search&utm_term=pqc+scanner&gclid=Cj0-org_1`);
    const offer = page.getByTestId('org-offer');
    await see(offer.getByRole('heading', { level: 2 }), exact('Is your whole organization ready?'), 20000);
    await see(offer, /This result covers one host\./);
    await see(offer, /starting from at-risk\.example/);
    await see(offer, /within two business days/);
    // It sits under the score, in the left column, away from the summary's buttons: the recommendations follow
    // those directly. The field and its button are in the first screen at 1440x900 and at 1280x800.
    const place = () =>
      page.evaluate(`(() => { const b = (s) => document.querySelector(s).getBoundingClientRect(); const o = b('[data-testid="org-offer"]'); return { inAside: !!document.querySelector('.report .aside [data-testid="org-offer"]'), statusBottom: b('.status-line').bottom, top: o.top, left: o.left, right: o.right, ringLeft: b('[data-testid="ring"]').left, mainLeft: b('.report .main').left, actionsBottom: b('.summary .actions').bottom, recTop: b('.recommendations').top, buttonBottom: b('[data-testid="org-offer"] button').bottom, fieldWidth: b('[data-testid="org-offer"] input[type=email]').width }; })()`) as Promise<Record<string, number> & { inAside: boolean }>;
    const at1440 = await place();
    expect(at1440.inAside).toBe(true);
    expect(at1440.top).toBeGreaterThan(at1440.statusBottom);
    expect(at1440.right).toBeLessThanOrEqual(at1440.mainLeft);
    expect(at1440.recTop - at1440.actionsBottom).toBeLessThan(60);
    expect(at1440.fieldWidth).toBeGreaterThanOrEqual(240);
    expect(at1440.buttonBottom).toBeLessThanOrEqual(900);
    // The host stays in one piece with its full stop: a name with a hyphen would break at it in the narrow column.
    const hostBox = await offer.locator('.org-host').boundingBox();
    expect(((await offer.locator('.org-host').textContent()) ?? '').trim()).toBe('at-risk.example.');
    expect(hostBox!.height).toBeLessThan(30);
    // The column follows the reading while it fits the window; in a shorter window it scrolls with the page.
    const asidePosition = () => page.evaluate(`getComputedStyle(document.querySelector('.report .aside')).position`);
    expect(await asidePosition()).toBe('sticky');
    await page.setViewportSize({ width: 1280, height: 800 });
    expect((await place()).buttonBottom).toBeLessThanOrEqual(800);
    expect(await asidePosition()).toBe('static');
    await page.setViewportSize({ width: 1440, height: 900 });
    const field = offer.getByRole('textbox', { name: 'Work email' });
    const send = offer.getByRole('button', { name: 'Request the report' });
    // Not an address: said in place, nothing posted. Enter works as the button does.
    await field.fill('not-an-address');
    await field.press('Enter');
    await see(offer.getByRole('alert'), exact('Enter a valid email address.'));
    expect(posted.length).toBe(0);
    await field.fill('Ana.Silva@bank.example');
    await send.click();
    await see(offer.getByTestId('org-sent'), /The report, starting from at-risk\.example, will reach Ana\.Silva@bank\.example within two business days\./);
    expect(await offer.getByRole('textbox').count()).toBe(0);
    expect(posted.length).toBe(1);
    expect(posted[0]).toMatchObject({ email: 'Ana.Silva@bank.example', host: 'at-risk.example', scanId: SCAN_ID, locale: 'en', website: '', utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'qrl-search', utm_term: 'pqc scanner', gclid: 'Cj0-org_1' });
    expect(String(posted[0].view)).toMatch(/^[0-9a-f]{24}$/);
    // Nothing is kept in the browser.
    expect(await page.evaluate('localStorage.length + sessionStorage.length + document.cookie.length')).toBe(0);
    expect(errors).toEqual([]);
    await context.close();
  });

  test('a request the edge could not take says so and keeps the field; a visit no ad brought sends no click identifier', async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    const page = await context.newPage();
    await liveScan(page);
    const posted: Record<string, unknown>[] = [];
    let status = 429;
    await page.route('**/api/org-request', async (route) => {
      posted.push(route.request().postDataJSON());
      await route.fulfill({ status, contentType: 'application/json', body: status === 200 ? '{"ok":true}' : '{"error":"Too many requests","code":"rate"}' });
    });
    await page.goto(`${vite.url}/scan?host=at-risk.example`);
    const offer = page.getByTestId('org-offer');
    await see(offer.getByRole('heading', { level: 2 }), undefined, 20000);
    await offer.getByRole('textbox').fill('ana@bank.example');
    await offer.getByRole('button').click();
    await see(offer.getByRole('alert'), exact('The request could not be sent. Please try again in a moment.'));
    expect(await offer.getByRole('textbox').inputValue()).toBe('ana@bank.example');
    status = 200;
    await offer.getByRole('button').click();
    await see(offer.getByTestId('org-sent'));
    expect(posted.length).toBe(2);
    expect(Object.keys(posted[1])).not.toContain('gclid');
    expect(Object.keys(posted[1])).not.toContain('view');
    await context.close();
  });

  test('an emulated scan shows the offer and posts nothing; a shared result offers it too; an address, and paper, do not', async () => {
    const { page, errors } = await open('/scan?host=protected.example&demo=protected');
    let posts = 0;
    await page.route('**/api/org-request', async (route) => {
      posts++;
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    });
    const offer = page.getByTestId('org-offer');
    await see(offer.getByRole('heading', { level: 2 }), undefined, 20000);
    await offer.getByRole('textbox').fill('ana@bank.example');
    await offer.getByRole('button').click();
    await see(offer.getByTestId('org-sent'));
    expect(posts).toBe(0);
    // On paper the report is the result alone.
    await page.emulateMedia({ media: 'print' });
    expect(await offer.isVisible()).toBe(false);
    await page.emulateMedia({ media: 'screen' });
    // A shared result: the reader may be the organization the letter went to.
    await page.goto(`${vite.url}/r/demo-exposed`);
    await see(page.getByTestId('org-offer').getByRole('heading', { level: 2 }), exact('Is your whole organization ready?'), 20000);
    // An address has no organization to look up.
    await page.goto(`${vite.url}/scan?host=203.0.113.7&demo=protected`);
    await see(page.getByTestId('next-step'), undefined, 20000);
    expect(await page.getByTestId('org-offer').count()).toBe(0);
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('on a phone, in every language, the offer reads in that language and nothing overflows', async () => {
    const titles: Record<string, string> = {};
    for (const prefix of ['', '/es', '/pt', '/fr', '/de', '/ja']) {
      const { page } = await open(`${prefix}/scan?host=exposed.example&demo=exposed`, { width: 390, height: 844 });
      const offer = page.getByTestId('org-offer');
      await see(offer.getByRole('heading', { level: 2 }), undefined, 20000);
      titles[prefix] = ((await offer.getByRole('heading', { level: 2 }).textContent()) ?? '').trim();
      const fit = (await page.evaluate(`(() => { const o = document.querySelector('[data-testid="org-offer"]'); const edge = (e) => e.getBoundingClientRect(); const right = Math.max(...[...o.querySelectorAll('input[type=email], button, p, h2')].map((e) => edge(e).right)); return { right, limit: edge(o).right, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()`)) as { right: number; limit: number; overflow: number };
      expect({ prefix, inside: fit.right <= fit.limit + 0.5, overflow: fit.overflow <= 0 }).toEqual({ prefix, inside: true, overflow: true });
      // The field and the button are a finger tall.
      const heights = (await page.evaluate(`[...document.querySelectorAll('[data-testid="org-offer"] input[type=email], [data-testid="org-offer"] button')].map((e) => Math.round(e.getBoundingClientRect().height))`)) as number[];
      expect({ prefix, tall: heights.every((h) => h >= 44) }).toEqual({ prefix, tall: true });
      await page.context().close();
    }
    expect(titles['']).toBe('Is your whole organization ready?');
    // On a phone the score comes first, then the verdict and the recommendations, then the question, then the details.
    const { page } = await open('/scan?host=at-risk.example&demo=at-risk', { width: 390, height: 844 });
    await see(page.getByTestId('org-offer').getByRole('heading', { level: 2 }), undefined, 20000);
    const order = (await page.evaluate(`(() => { const y = (s) => document.querySelector(s).getBoundingClientRect(); return { ringBottom: y('[data-testid="ring"]').bottom, summaryTop: y('[data-testid="summary"]').top, recBottom: y('.recommendations').bottom, offerTop: y('[data-testid="org-offer"]').top, offerBottom: y('[data-testid="org-offer"]').bottom, techTop: y('details.tech').top, ringCentre: (y('[data-testid="ring"]').left + y('[data-testid="ring"]').right) / 2 }; })()`)) as Record<string, number>;
    expect(order.summaryTop).toBeGreaterThanOrEqual(order.ringBottom);
    expect(order.offerTop).toBeGreaterThanOrEqual(order.recBottom);
    expect(order.techTop).toBeGreaterThan(order.offerBottom);
    expect(Math.abs(order.ringCentre - 195)).toBeLessThanOrEqual(1);
    await page.context().close();
    expect(new Set(Object.values(titles)).size).toBe(6);
  });

  test('the private metrics view lists the requests: who, of which domain, from which result, brought by what', async () => {
    const { page, errors } = await open('/metrics?demo=1');
    await see(page.getByRole('heading', { name: 'Organization report requests' }));
    await see(page.getByTestId('metric-org-requests'), /\d/);
    const rows = page.getByTestId('org-request-row');
    expect(await rows.count()).toBeGreaterThanOrEqual(3);
    const first = rows.first();
    await see(first.getByTestId('org-email'), /@/);
    await see(first.getByTestId('org-kind'), /Host's domain|Work address|Free provider/);
    // The address opens a message; the host opens the result the request was made under.
    expect(await first.getByTestId('org-email').getByRole('link').getAttribute('href')).toMatch(/^mailto:[^@]+@/);
    expect(await first.locator('a[href^="/r/"]').getAttribute('href')).toMatch(/^\/r\/[A-Za-z0-9_-]{12}$/);
    await see(first, /EXPOSED|AT RISK|PROTECTED|READY/);
    await see(first, /\d{4}-\d{2}-\d{2}/);
    // The three kinds of address are told apart, and an ad's keyword shows where there was one.
    const kinds = await page.getByTestId('org-kind').allTextContents();
    expect(new Set(kinds.map((k) => k.trim()))).toEqual(new Set(["Host's domain", 'Work address', 'Free provider']));
    await see(rows.filter({ hasText: 'google' }).first().getByTestId('org-from'), /google · pqc scanner/);
    // Short cells stay on one line: the result and the day are read down the column.
    const lines = (await page.evaluate(`[...document.querySelectorAll('[data-testid="org-request-row"]')].map((r) => { const text = (s) => { const range = document.createRange(); range.selectNodeContents(r.querySelector(s)); return range.getBoundingClientRect().height; }; return Math.max(text('[data-testid="org-result"]'), text('[data-testid="org-email"] a')); })`)) as number[];
    expect(Math.max(...lines)).toBeLessThan(30);
    // The list sits above the hosts table: it is the first thing read after the counts and trends.
    const order = (await page.evaluate(`[...document.querySelectorAll('.metrics h2')].map((h) => h.textContent)`)) as string[];
    expect(order.indexOf('Organization report requests')).toBeLessThan(order.indexOf('Hosts tested'));
    // No table wider than its wrap at 1440.
    const wide = (await page.evaluate(`(() => { const t = document.querySelector('[data-testid="org-request-row"]').closest('.table-wrap'); return t.scrollWidth - t.clientWidth; })()`)) as number;
    expect(wide).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
    await page.context().close();
    // On a phone the list keeps who (with the kind of address), which host, the result and when, and does not scroll sideways.
    const phone = await open('/metrics?demo=1', { width: 390, height: 844 });
    await see(phone.page.getByTestId('org-request-row').first());
    const narrow = (await phone.page.evaluate(`(() => { const t = document.querySelector('[data-testid="org-request-row"]').closest('.table-wrap'); return t.scrollWidth - t.clientWidth; })()`)) as number;
    expect(narrow).toBeLessThanOrEqual(0);
    expect(await phone.page.getByTestId('org-kind').first().isVisible()).toBe(true);
    expect(await phone.page.getByTestId('org-from').first().isVisible()).toBe(false);
    await phone.page.context().close();
  });
});

describe('view 3: the private metrics view', () => {
  test('counts first, trends second, failures third, from emulated data', async () => {
    const { page, errors } = await open('/metrics?demo=1');
    await see(page.getByRole('heading', { level: 1 }), exact('Metrics'));
    await see(page.getByTestId('metric-scans'), /\d/);
    // Scans counts every scan ever made; the 30-day count takes the tile Cache hits had.
    const tile = (id: string) => page.evaluate(`document.querySelector('[data-testid="${id}"]').parentElement.querySelector('.label').textContent`);
    expect(await tile('metric-scans')).toBe('Scans');
    expect(await tile('metric-scans-30d')).toBe('Scans, 30 days');
    const allTime = Number((await page.getByTestId('metric-scans').innerText()).replace(/\D/g, ''));
    const month = Number((await page.getByTestId('metric-scans-30d').innerText()).replace(/\D/g, ''));
    expect(allTime).toBeGreaterThan(month);
    expect(await page.getByText('Cache hits', { exact: true }).count()).toBe(0);
    await see(page.getByTestId('metric-hosts'), /\d/);
    await see(page.getByTestId('metric-pdfs'), /\d/);
    await see(page.getByTestId('metric-share'), /^\s*\d+%\s*$/);
    // Twelve counts in two full rows of six at 1440.
    const counts = (await page.evaluate("[...document.querySelector('.metrics .counts').querySelectorAll('.count')].map(c => Math.round(c.getBoundingClientRect().top))")) as number[];
    expect(counts.length).toBe(12);
    expect(new Set(counts).size).toBe(2);
    await see(page.getByRole('heading', { name: 'Readiness over time' }));
    await see(page.getByRole('heading', { name: 'Failures' }));
    expect(await page.getByTestId('trend-day').count()).toBeGreaterThan(7);
    await see(page.getByRole('heading', { name: 'Hosts tested' }));
    const rows = page.getByTestId('host-row');
    expect(await rows.count()).toBeGreaterThan(3);
    const first = rows.first();
    await see(first.getByTestId('host-stage'), /EXPOSED|AT RISK|PROTECTED|READY/);
    await see(first.getByTestId('host-score'), /^\s*\d+\s*$/);
    expect(await first.getByRole('link').getAttribute('href')).toMatch(/^\/r\/[A-Za-z0-9_-]+$/);
    await see(page.getByRole('heading', { name: 'Studies' }));
    expect(await page.getByTestId('study-row').count()).toBeGreaterThanOrEqual(1);
    // The emails readers leave in the Download dialog: who, for which host, when.
    await see(page.getByRole('heading', { name: 'Quarterly report requests' }));
    await see(page.getByTestId('metric-subscriptions'), /\d/);
    const sub = page.getByTestId('subscription-row').first();
    await see(sub, /@/);
    await see(sub, /\d{4}-\d{2}-\d{2}/);
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('visits: a section of visits per day with pages, sources and devices, from the same emulated data', async () => {
    const { page, errors } = await open('/metrics?demo=1');
    await see(page.getByRole('heading', { name: 'Visits' }));
    await see(page.getByTestId('metric-visits'), /\d/);
    // Google Ads conversions, behind the same Access: its click file and the Data Manager events.
    expect(await page.getByRole('link', { name: 'Google Ads click file' }).getAttribute('href')).toBe('/api/metrics?conversions=csv');
    expect(await page.getByRole('link', { name: 'Data Manager events' }).getAttribute('href')).toBe('/api/metrics?conversions=json');
    // Thirty bars, one per day, every day present even when quiet; the newest is the last.
    expect(await page.getByTestId('visit-day').count()).toBe(30);
    const titles = (await page.getByTestId('visit-day').evaluateAll((els) => els.map((e) => e.getAttribute('title')))) as string[];
    expect(titles[29]).toMatch(/^\d{4}-\d{2}-\d{2}: \d+ visits$/);
    expect(titles.map((t) => t.slice(0, 10))).toEqual([...titles.map((t) => t.slice(0, 10))].sort());
    await see(page.getByTestId('visit-page').first(), /Home/);
    await see(page.getByTestId('visit-source').first(), /Direct/);
    await see(page.getByTestId('visit-devices'), /^\s*[\d,]+ \/ [\d,]+\s*$/);
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('every public page counts its visit once it is shown, with the view it asked for; the private one does not', async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const visits: Record<string, unknown>[] = [];
    await page.route('**/api/visit', async (route) => {
      visits.push(route.request().postDataJSON());
      await route.fulfill({ status: 204 });
    });
    await page.goto(`${vite.url}/scan/example.com?demo=1&utm_source=test-suite`);
    await see(page.getByRole('heading', { level: 1 }));
    await page.waitForTimeout(300);
    expect(visits.length).toBe(1);
    expect(visits[0]).toMatchObject({ path: '/scan/example.com', locale: 'en', utm_source: 'test-suite' });
    await page.goto(`${vite.url}/es/`);
    await see(page.getByRole('heading', { level: 1 }));
    await page.waitForTimeout(300);
    expect(visits.length).toBe(2);
    expect(visits[1]).toMatchObject({ path: '/es/', locale: 'es' });
    await page.goto(`${vite.url}/metrics?demo=1`);
    await see(page.getByRole('heading', { level: 1 }), exact('Metrics'));
    await page.waitForTimeout(300);
    expect(visits.length).toBe(2);
    await context.close();
  });

  test('an ad visit keeps its keyword, and the scan it leads to carries the landing tags (held in memory, never stored)', async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const visits: Record<string, unknown>[] = [];
    await page.route('**/api/visit', async (route) => {
      visits.push(route.request().postDataJSON());
      await route.fulfill({ status: 204 });
    });
    const tags = { utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'qrl-search', utm_term: 'quantum ready test' };
    await page.goto(`${vite.url}/?demo=protected&${new URLSearchParams(tags)}`);
    const field = page.getByRole('textbox', { name: 'Host' });
    await see(field);
    await page.waitForTimeout(300);
    expect(visits.length).toBe(1);
    expect(visits[0]).toMatchObject({ path: '/', ...tags });
    await field.fill('protected.example');
    await field.press('Enter');
    await see(page.getByTestId('ring'));
    await page.waitForTimeout(300);
    expect(visits.length).toBe(2);
    expect(visits[1]).toMatchObject(tags);
    expect(String(visits[1].path)).toStartWith('/scan');
    expect(await page.evaluate('localStorage.length + sessionStorage.length + document.cookie.length')).toBe(0);
    await context.close();
  });

  test('an ad\'s click identifiers ride only with the scan view\'s count, with the page load\'s number; the landing count never carries them', async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const visits: Record<string, unknown>[] = [];
    await page.route('**/api/visit', async (route) => {
      visits.push(route.request().postDataJSON());
      await route.fulfill({ status: 204 });
    });
    await page.goto(`${vite.url}/?demo=protected&utm_source=google&utm_medium=cpc&utm_campaign=qrl-search&utm_term=pqc+scanner&gclid=Cj0-qrl_1&gbraid=0AAA`);
    const field = page.getByRole('textbox', { name: 'Host' });
    await see(field);
    await page.waitForTimeout(300);
    expect(Object.keys(visits[0])).not.toContain('gclid');
    expect(Object.keys(visits[0])).not.toContain('view');
    await field.fill('protected.example');
    await field.press('Enter');
    await see(page.getByTestId('ring'));
    await page.waitForTimeout(300);
    expect(visits[1]).toMatchObject({ utm_term: 'pqc scanner', gclid: 'Cj0-qrl_1', gbraid: '0AAA' });
    expect(Object.keys(visits[1])).not.toContain('wbraid');
    expect(String(visits[1].view)).toMatch(/^[0-9a-f]{24}$/);
    expect(await page.evaluate('localStorage.length + sessionStorage.length + document.cookie.length')).toBe(0);
    await context.close();
  });

  test('the metrics view lists the ad keywords that brought visits', async () => {
    const { page, errors } = await open('/metrics?demo=1');
    await see(page.getByRole('heading', { name: 'Keywords (utm_term)' }));
    await see(page.getByTestId('visit-term').first(), /quantum ready test: \d+/);
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('the hosts table: search, stage chips, sortable columns, 50 to a page, and an .xlsx export', async () => {
    const { page, errors } = await open('/metrics?demo=1');
    await see(page.getByRole('heading', { name: 'Hosts tested' }));
    const rows = page.getByTestId('host-row');
    const all = await rows.count();
    expect(all).toBeGreaterThan(3);
    // The table says what it is showing: all of them, one page.
    await see(page.getByTestId('hosts-count'), new RegExp(`1\u2013${all} of ${all}`));
    // The default order is the most recently tested first, as the notice says.
    const order = async () => (await page.evaluate("[...document.querySelectorAll('[data-testid=host-row] td:first-child')].map(td => td.textContent.trim())")) as string[];
    expect(await order()).toEqual(['ready.example', 'protected.example', 'at-risk.example', 'exposed.example:1012', 'shop.example', 'intranet-portal.example']);
    // The search narrows as it is typed; a stage chip narrows further; All brings everything back.
    const search = page.getByRole('searchbox', { name: 'Search hosts' });
    await search.fill('shop');
    expect(await rows.count()).toBe(1);
    await see(rows.first(), /shop\.example/);
    await search.fill('');
    expect(await rows.count()).toBe(all);
    await page.getByRole('button', { name: /^Exposed 1$/ }).click();
    expect(await rows.count()).toBe(1);
    await see(rows.first().getByTestId('host-stage'), exact('EXPOSED'));
    await page.getByRole('button', { name: /^Exposed 1$/ }).click(); // a chip toggles off
    expect(await rows.count()).toBe(all);
    // Score and scans narrow by number, both ends.
    await page.getByRole('searchbox', { name: 'Search hosts' });
    await page.getByLabel('Minimum score').fill('80');
    expect(await rows.count()).toBe(2);
    await page.getByLabel('Minimum scans').fill('5');
    expect(await rows.count()).toBe(1);
    await see(page.getByTestId('hosts-count'), /narrowed from 6/);
    await page.getByRole('button', { name: 'Clear filters' }).click();
    expect(await rows.count()).toBe(all);
    // A header sorts: numbers biggest first, then the other way; names from the top.
    const scores = async () => (await page.getByTestId('host-score').allTextContents()).map((t) => Number(t.trim()));
    const nonIncreasing = (ns: number[]) => ns.every((n, i) => i === 0 || ns[i - 1] >= n);
    const nonDecreasing = (ns: number[]) => ns.every((n, i) => i === 0 || ns[i - 1] <= n);
    await page.getByRole('button', { name: 'Score' }).click();
    expect(nonIncreasing(await scores())).toBe(true);
    expect(await page.getByRole('button', { name: /^Score/ }).locator('xpath=..').getAttribute('aria-sort')).toBe('descending');
    await page.getByRole('button', { name: 'Score' }).click();
    expect(nonDecreasing(await scores())).toBe(true);
    await page.getByRole('button', { name: 'Host' }).click();
    expect((await order()).slice(0, 2)).toEqual(['at-risk.example', 'exposed.example:1012']);
    // No match says so, rather than showing an empty table with no explanation.
    await search.fill('nothing.matches.this');
    expect(await rows.count()).toBe(0);
    await see(page.getByTestId('hosts-empty'), /No host matches/i);
    await page.getByRole('button', { name: 'Clear filters' }).click();
    expect(await rows.count()).toBe(all);
    // The export is a real .xlsx downloaded as a blob: the tab stays on the metrics view.
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('hosts-export').click()]);
    expect(download.suggestedFilename()).toMatch(/^quantum-ready-labs-hosts-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(page.url()).toContain('/metrics');
    const file = await download.path();
    const bytes = new Uint8Array(await Bun.file(file!).arrayBuffer());
    expect([...bytes.subarray(0, 2)]).toEqual([0x50, 0x4b]); // a zip, PK
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('a long host list pages 50 at a time, on a phone as on a desktop', async () => {
    // The six rows above plus 131 more: 137 hosts, three pages, the last one short.
    const { page, errors } = await open('/metrics?demo=1&hosts=131');
    await see(page.getByRole('heading', { name: 'Hosts tested' }));
    const rows = page.getByTestId('host-row');
    expect(await rows.count()).toBe(50);
    await see(page.getByTestId('hosts-count'), /1\u201350 of 137/);
    await see(page.getByTestId('hosts-page'), /Page 1 of 3/);
    expect(await page.getByRole('button', { name: 'Previous page' }).isDisabled()).toBe(true);
    // Every column is offered on a desktop.
    expect(await page.getByRole('button', { name: /^Last tested/ }).isVisible()).toBe(true);
    await page.getByRole('button', { name: 'Next page' }).click();
    await see(page.getByTestId('hosts-page'), /Page 2 of 3/);
    await see(page.getByTestId('hosts-count'), /51\u2013100 of 137/);
    expect(await rows.count()).toBe(50);
    await page.getByRole('button', { name: 'Last page' }).click();
    await see(page.getByTestId('hosts-page'), /Page 3 of 3/);
    await see(page.getByTestId('hosts-count'), /101\u2013137 of 137/);
    expect(await rows.count()).toBe(37);
    expect(await page.getByRole('button', { name: 'Next page' }).isDisabled()).toBe(true);
    // A filter resets the pager: page 3 of a narrowed list is noise.
    await page.getByRole('searchbox', { name: 'Search hosts' }).fill('host-');
    await see(page.getByTestId('hosts-page'), /Page 1 of 3/);
    // Phones matter here: the row keeps host, stage and score, the two low-priority columns go, and
    // the table fits its wrap instead of scrolling sideways inside it.
    await page.setViewportSize({ width: 390, height: 844 });
    const first = rows.first();
    await see(first.getByRole('link'));
    await see(first.getByTestId('host-stage'));
    await see(first.getByTestId('host-score'));
    expect(await page.getByRole('button', { name: 'Last tested' }).isVisible()).toBe(false);
    const wrap = (await page.evaluate("(() => { const w = document.querySelector('.table-wrap'); return { scroll: w.scrollWidth, client: w.clientWidth }; })()")) as { scroll: number; client: number };
    expect(wrap.scroll).toBeLessThanOrEqual(wrap.client + 1);
    const overflow = await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    expect(overflow).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('view 4: the API page tells an agent how to scan, read, and fetch the PDF', async () => {
    const { page, errors } = await open('/api');
    await see(page.getByRole('heading', { level: 1 }), exact('The API'));
    await see(page.getByTestId('api-scan'), /POST \/api\/scan/);
    await see(page.getByTestId('api-scan'), /Accept: application\/json/);
    await see(page.getByTestId('api-result'), /GET \/api\/result\//);
    await see(page.getByTestId('api-report'), /GET \/api\/report\//);
    await see(page.getByTestId('api-limits'), /20 scans/);
    expect(await page.getByRole('link', { name: 'openapi.json' }).getAttribute('href')).toBe('/openapi.json');
    expect(await page.getByRole('link', { name: 'llms.txt' }).getAttribute('href')).toBe('/llms.txt');
    expect(errors).toEqual([]);
    await page.context().close();
  });
});

describe('view 5: a study, the state-of-readiness note', () => {
  test('the figures, the calm paragraph, every institution with its links, a filter by stage', async () => {
    const { page, errors } = await open('/studies/florida-financial-2026q4');
    await see(page.getByRole('heading', { level: 1 }), /Florida/);
    // The lead states the figures; the next paragraph says nothing is broken today (alarmism is a bug).
    await see(page.getByTestId('study-lead'), /81/);
    await see(page.getByTestId('study-lead'), /54/);
    await see(page.getByTestId('study-calm'), /nothing is broken today/i);
    await see(page.getByTestId('study-calm'), /The risk is time/);
    await see(page.getByTestId('study-calm'), /The fix is small/);
    // Stage words in the prose carry the stage colour, the same as the count under them.
    const inline = page.locator('[data-testid=study-lead] [data-stage=exposed]').first();
    await see(inline, exact('Exposed'));
    const inlineColour = await inline.evaluate('el => getComputedStyle(el).color');
    const countColour = await page.getByTestId('count-exposed').evaluate('el => getComputedStyle(el).color');
    expect(inlineColour).toBe(countColour);
    // Four counts, one per stage, and a distribution bar with four segments.
    await see(page.getByTestId('count-exposed'), exact('10'));
    await see(page.getByTestId('count-at-risk'), exact('17'));
    await see(page.getByTestId('count-protected'), exact('30'));
    await see(page.getByTestId('count-ready'), exact('24'));
    expect(await page.getByTestId('study-bar').locator('.seg').count()).toBe(4);
    // Every institution, alphabetical, with stage, score, the result page and the PDF.
    const rows = page.getByTestId('institution-row');
    expect(await rows.count()).toBe(81);
    const first = rows.first();
    await see(first.getByTestId('institution-name'), exact('121 Financial Credit Union'));
    await see(first.getByTestId('institution-stage'), exact('AT RISK'));
    await see(first.getByTestId('institution-score'), exact('43'));
    expect(await first.getByRole('link', { name: 'Report' }).getAttribute('href')).toMatch(/^https:\/\/quantumreadylabs\.com\/r\/[A-Za-z0-9_-]{12}$/);
    expect(await first.getByRole('link', { name: 'PDF' }).getAttribute('href')).toMatch(/\/api\/report\/[A-Za-z0-9_-]{12}\.pdf$/);
    expect(await first.getByRole('link', { name: 'Test again' }).getAttribute('href')).toBe('/scan?host=121fcu.org');
    // The filter: Exposed shows the ten, All brings them back.
    await page.getByRole('button', { name: /^Exposed/ }).click();
    expect(await rows.count()).toBe(10);
    await see(rows.first().getByTestId('institution-stage'), exact('EXPOSED'));
    await page.getByRole('button', { name: /^All/ }).click();
    expect(await rows.count()).toBe(81);
    // The method states the date and the handshakes; the page ends with a way to check one's own host.
    await see(page.getByTestId('study-method'), /18 October 2026/);
    await see(page.getByTestId('study-method'), /fourteen TLS handshakes/i);
    // The coverage of this study: a dated text list, each entry linking to the piece, no logos.
    const press = page.getByTestId('study-press');
    await see(press.getByRole('heading', { level: 2 }), /In the press/);
    const items = press.getByRole('listitem');
    expect(await items.count()).toBeGreaterThanOrEqual(3);
    await see(items.first(), /Quantum Zeitgeist/);
    await see(press, /Practical Commerce Chamber/);
    await see(press, /Morgan County Citizen/);
    const hrefs = (await page.evaluate("[...document.querySelectorAll('[data-testid=study-press] li a')].map(a => a.getAttribute('href'))")) as string[];
    expect(hrefs.length).toBe(await items.count());
    for (const href of hrefs) expect(href).toMatch(/^https:\/\//);
    await see(page.getByRole('link', { name: /check your own host/i }));
    expect(await page.title()).toMatch(/Florida/);
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('on a phone the table keeps name, stage, score and the report link, and nothing overflows', async () => {
    const { page } = await open('/studies/florida-financial-2026q4', { width: 390, height: 844 });
    const first = page.getByTestId('institution-row').first();
    await see(first.getByTestId('institution-name'));
    await see(first.getByTestId('institution-stage'));
    await see(first.getByRole('link', { name: 'Report' }));
    expect(await first.getByTestId('institution-next').isVisible()).toBe(false);
    // The table itself fits the phone: no sideways scroll inside the wrap either.
    const tableRight = await page.evaluate("document.querySelector('.study-table').getBoundingClientRect().right");
    expect(tableRight).toBeLessThanOrEqual(390);
    const overflow = await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    expect(overflow).toBeLessThanOrEqual(0);
    await page.context().close();
  });

  test('an unknown study says so, and /studies lists the studies', async () => {
    const { page, errors } = await open('/studies/nope');
    await see(page.getByRole('heading', { level: 1 }), exact('No such study'));
    await page.goto(vite.url + '/studies');
    await see(page.getByRole('heading', { level: 1 }), exact('Studies'));
    expect(await page.getByRole('link', { name: /Florida/ }).getAttribute('href')).toBe('/studies/florida-financial-2026q4');
    expect(errors).toEqual([]);
    await page.context().close();
  });
});

describe('languages: detected, chosen, remembered', () => {
  const pathOf = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search;

  test('a Spanish browser lands on /es/ in Spanish; links, refusals and the selector follow', async () => {
    const { page, errors } = await open('/', undefined, 'es-MX');
    await see(page.getByRole('heading', { level: 1 }), exact('¿Está listo para la era cuántica?'));
    expect(pathOf(page)).toBe('/es/');
    expect(await page.evaluate('document.documentElement.lang')).toBe('es');
    const selector = page.getByRole('combobox', { name: 'Idioma' });
    expect(await selector.inputValue()).toBe('es');
    expect(await selector.locator('option').allTextContents()).toEqual(['English', 'Español', 'Português', 'Français', 'Deutsch', '日本語']);
    const nav = page.getByRole('navigation', { name: 'Site' });
    expect(await nav.getByRole('link', { name: 'Estudios' }).getAttribute('href')).toBe('/es/studies');
    await see(page.getByRole('heading', { name: 'Preguntas' }));
    await page.getByRole('textbox', { name: 'Host' }).fill('not a host');
    await page.getByRole('button', { name: 'Probar' }).click();
    await see(page.getByRole('alert'), exact('No es un nombre de host válido.'));
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('the selector translates the report in place, without scanning again, and the choice is remembered', async () => {
    const { page, errors } = await open('/scan?host=protected.example&demo=protected');
    await see(page.getByTestId('next-step'), /Retire RSA key transport/, 15000);
    await page.getByRole('combobox', { name: 'Language' }).selectOption('fr');
    expect(pathOf(page)).toBe('/fr/scan?host=protected.example&demo=protected');
    // The finished report is re-worded at once; a new scan would hide the next step for seconds.
    await see(page.getByTestId('next-step'), /Retirez les suites de chiffrement/, 400);
    await see(page.getByTestId('stage-word'), exact('PROTÉGÉ'));
    await see(page.getByRole('heading', { level: 1 }), exact('Prêt pour l’ère quantique'));
    await see(page.getByTestId('verdict'), /protégées contre un futur déchiffrement quantique/);
    // Label and value are joined the French way, with a no-break space before the colon.
    await see(page.getByTestId('key-exchange-card'), /Groupes hybrides\u00a0: X25519MLKEM768/);
    expect(await page.title()).toBe('protected.example\u00a0: protégé · Quantum Ready Labs');
    expect(await page.evaluate('document.documentElement.lang')).toBe('fr');
    // An unprefixed address now opens in French: the choice beats the browser's English.
    await page.goto(vite.url + '/');
    await see(page.getByRole('heading', { level: 1 }), exact('Êtes-vous prêt pour l’ère quantique\u00a0?'));
    expect(pathOf(page)).toBe('/fr/');
    // And choosing English sticks too, even after a reload of the root.
    await page.getByRole('combobox', { name: 'Langue' }).selectOption('en');
    expect(pathOf(page)).toBe('/');
    await page.reload();
    await see(page.getByRole('heading', { level: 1 }), exact('Are you quantum ready?'));
    expect(pathOf(page)).toBe('/');
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('a shared link keeps its language whatever the browser speaks', async () => {
    const { page, errors } = await open('/es/r/demo-at-risk', undefined, 'de-DE');
    await see(page.getByTestId('stage-word'), exact('EN RIESGO'));
    expect(pathOf(page)).toBe('/es/r/demo-at-risk');
    await see(page.getByTestId('next-step'), /Active el intercambio de claves híbrido/);
    await see(page.getByTestId('certificate-card'), /Clásico, como toda la web pública/);
    await see(page.getByRole('link', { name: 'Pruebe su propio host' }));
    expect(await page.getByRole('link', { name: 'Pruebe su propio host' }).getAttribute('href')).toBe('/es/');
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('a refusal from the edge is said in the reader\'s language, from its code', async () => {
    const { page } = await open('/ja/scan?host=example.com');
    await page.route('**/api/scan', (route) =>
      route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'Too many scans from your address. Please wait a few minutes.', code: 'rate-caller' }) }),
    );
    await page.reload();
    await see(page.getByRole('heading', { level: 1 }), exact('診断は実行されませんでした'));
    await see(page.getByTestId('verdict'), exact('お使いのアドレスからの診断が多すぎます。数分お待ちください。'));
    await page.context().close();
  });

  test('the study page reads in German: prose, live figures in colour, table, filter, method, press', async () => {
    const { page, errors } = await open('/de/studies/florida-financial-2026q4');
    await see(page.getByRole('heading', { level: 1 }), /^Banken und Kreditgenossenschaften in Florida/);
    await see(page.getByTestId('study-lead'), /^Von 81 Banken/);
    await see(page.getByTestId('study-lead'), /Der Median liegt bei 85 von 100/);
    const inline = page.locator('[data-testid=study-lead] [data-stage=exposed]').first();
    await see(inline, exact('Ungeschützt'));
    expect(await inline.evaluate('el => getComputedStyle(el).color')).toBe(await page.getByTestId('count-exposed').evaluate('el => getComputedStyle(el).color'));
    await see(page.getByTestId('study-calm'), /Heute ist nichts kaputt\./);
    await see(page.getByTestId('count-exposed'), exact('10'));
    await see(page.getByRole('columnheader', { name: 'Institut' }));
    const first = page.getByTestId('institution-row').first();
    await see(first.getByTestId('institution-stage'), exact('GEFÄHRDET'));
    await see(first.getByTestId('institution-next'), /Aktivieren Sie hybriden Post-Quanten-Schlüsselaustausch/);
    expect(await first.getByRole('link', { name: 'Bericht' }).getAttribute('href')).toMatch(/^https:\/\/quantumreadylabs\.com\/de\/r\/[A-Za-z0-9_-]{12}$/);
    expect(await first.getByRole('link', { name: 'Erneut testen' }).getAttribute('href')).toBe('/de/scan?host=121fcu.org');
    await page.getByRole('button', { name: /^Ungeschützt/ }).click();
    expect(await page.getByTestId('institution-row').count()).toBe(10);
    await see(page.getByTestId('study-method'), /18\. Oktober 2026/);
    await see(page.getByTestId('study-press').getByRole('heading', { level: 2 }), exact('In der Presse'));
    await see(page.getByTestId('study-press'), /hat darüber geschrieben/);
    expect(await page.title()).toMatch(/^Banken und Kreditgenossenschaften in Florida/);
    await page.goto(vite.url + '/ja/studies');
    await see(page.getByRole('heading', { level: 1 }), exact('調査'));
    expect(await page.getByRole('link', { name: /フロリダ/ }).getAttribute('href')).toBe('/ja/studies/florida-financial-2026q4');
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('on a phone, in every language, the study table still fits', async () => {
    for (const prefix of ['/de', '/es', '/pt', '/fr', '/ja']) {
      const { page } = await open(`${prefix}/studies/florida-financial-2026q4`, { width: 390, height: 844 });
      await see(page.getByTestId('institution-row').first().getByTestId('institution-name'));
      const fit = (await page.evaluate("(() => { const t = document.querySelector('.study-table'); return t.getBoundingClientRect().right - t.parentElement.getBoundingClientRect().right; })()")) as number;
      // Measured against its own scrolling wrap: a table wider than the wrap scrolls sideways out of sight.
      expect({ prefix, fits: fit <= 0.5 }).toEqual({ prefix, fits: true });
      const overflow = await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');
      expect(overflow).toBeLessThanOrEqual(0);
      await page.context().close();
    }
  });

  test('on a phone, in the longest words of every language, the selector stays and the ring word fits', async () => {
    const ringFit = (page: Page) =>
      page.evaluate(`(() => {
        const ring = document.querySelector('[data-testid="ring"] svg').getBoundingClientRect();
        const word = document.querySelector('[data-testid="stage-word"]').getBoundingClientRect();
        const r = ring.width / 2, cx = ring.left + r, cy = ring.top + r;
        // Every corner of the word's box sits inside the track circle (radius 110 of 130), with a margin.
        const inner = r * (104 / 130);
        const corners = [[word.left, word.top], [word.right, word.top], [word.left, word.bottom], [word.right, word.bottom]];
        return { inside: corners.every(([x, y]) => Math.hypot(x - cx, y - cy) <= inner) };
      })()`);
    const { page, errors } = await open('/de/scan?host=exposed.example:1012&demo=exposed', { width: 390, height: 844 });
    await see(page.getByTestId('stage-word'), exact('UNGESCHÜTZT'), 15000);
    await see(page.getByTestId('next-step'), /Aktivieren Sie TLS 1.3/, 15000);
    await see(page.getByRole('combobox', { name: 'Sprache' }));
    expect(await ringFit(page)).toEqual({ inside: true });
    const overflow = await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    expect(overflow).toBeLessThanOrEqual(0);
    // A refused scan shows the longest labels of all (the unreachable stage) in the ring.
    await page.route('**/api/scan', (route) => route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'busy', code: 'engine-busy' }) }));
    for (const [prefix, word] of [['/de', 'UNERREICHBAR'], ['/es', 'INACCESIBLE'], ['', 'UNREACHABLE'], ['/fr', 'INJOIGNABLE'], ['/pt', 'INACESSÍVEL']] as const) {
      await page.goto(`${vite.url}${prefix}/scan?host=example.com`);
      await see(page.getByTestId('stage-word'), exact(word));
      expect({ word, ...((await ringFit(page)) as { inside: boolean }) }).toEqual({ word, inside: true });
    }
    expect(errors).toEqual([]);
    await page.context().close();
  });
});

describe('the glass: the head of the private metrics view', () => {
  // The glass is drawn in a stage of 1344 x 756 pixels scaled into its band; ?still=1 freezes it at
  // its resting pose so that positions do not depend on the clock. The hook exists on the dev server only.
  const ready = (page: Page) => page.waitForFunction('window.__glass && window.__glass.ready === true', undefined, { timeout: 20000 });
  const openGlass = async (query = '', viewport?: { width: number; height: number }) => {
    const o = await open(`/metrics?demo=1&still=1${query}`, viewport);
    await ready(o.page);
    return o;
  };
  const settle = (page: Page) => page.waitForTimeout(160);
  /** Where the stage sits on the page, and its scale. */
  const stage = (page: Page) => page.evaluate(`(() => { const r = document.querySelector('.glass-stage').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, k: r.width / 1344 }; })()`) as Promise<{ x: number; y: number; w: number; h: number; k: number }>;
  type Seat = { id: string; x: number; y: number; r: number; host: string | null; fresh: boolean };
  /** The nodes of the hologram, in page coordinates. */
  const nodes = (page: Page) => page.evaluate('window.__glass.nodes()') as Promise<Seat[]>;
  const node = async (page: Page, id: string) => (await nodes(page)).find((n) => n.id === id)!;
  const view = (page: Page) => page.evaluate('window.__glass.view()') as Promise<{ z: number; x: number; y: number }>;
  const shown = (page: Page, part: string) => page.evaluate(`document.querySelector('.glass-stage [data-part="${part}"]').getAttribute('opacity') !== '0'`) as Promise<boolean>;
  const words = (page: Page, within = '.glass-stage') => page.evaluate(`[...document.querySelectorAll('${within} text')].map((t) => t.textContent).filter(Boolean)`) as Promise<string[]>;
  const centre = async (page: Page, selector: string) => {
    const b = (await page.locator(selector).first().boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  /** Mean luminance (0..255) of a rectangle of the page, read back from a screenshot inside the page itself. */
  const luminance = async (page: Page, clip: { x: number; y: number; width: number; height: number }): Promise<number> => {
    const shot = (await page.screenshot({ clip })).toString('base64');
    return page.evaluate(`(async () => { const img = new Image(); img.src = 'data:image/png;base64,${shot}'; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; return s / (d.length / 4); })()`) as Promise<number>;
  };

  test('under the top bar, edge to edge: the instruments carry the emulated figures, the hologram is lit, and the title and the counts follow', async () => {
    const { page, errors } = await openGlass();
    const box = (await page.evaluate(`(() => { const b = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, width: r.width, height: r.height }; }; return { glass: b('[data-testid="glass"]'), bar: b('.topbar'), title: b('.metrics h1'), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()`)) as Record<'glass' | 'bar' | 'title', { top: number; bottom: number; left: number; width: number; height: number }> & { overflow: number };
    expect(Math.abs(box.glass.top - box.bar.bottom)).toBeLessThan(1);
    expect(box.glass.left).toBe(0);
    expect(box.glass.width).toBe(1440);
    // As tall as its 1344 x 756 shape asks at this width, and never taller than what is left of the window.
    expect(box.glass.height).toBeCloseTo(Math.min((1440 * 756) / 1344, 900 - box.bar.bottom), 0);
    expect(box.title.top).toBeGreaterThanOrEqual(box.glass.bottom);
    expect(box.overflow).toBeLessThanOrEqual(0);
    // The stage fills the band and is centred in it.
    const st = await stage(page);
    expect(st.k).toBeCloseTo(Math.min(1440 / 1344, box.glass.height / 756), 3);
    expect(st.x + st.w / 2).toBeCloseTo(720, 0);

    const all = await words(page);
    for (const label of ['QRL // METRICS', '10 DEC // 23:41 UTC', '500 SCANS // 200 HOSTS', '300 REPORTS // 800 VIEWS', 'SHARE OF HOSTS PASSING', 'PUBLIC SCANNER TO DATE', 'STAGE MIX TO DATE', 'SCORE DISTRIBUTION', 'PAGE VIEWS // 7 DAYS', 'SCANS // 6 WEEKS', '70.0%', '85', '95.2%', 'QUANTUM READY', 'NO TLS 1.2', 'HOST-05.EXAMPLE', 'EXPOSED', 'NO ANSWER'])
      expect(all).toContain(label);
    const charts = (await page.evaluate(`(() => { const n = (s) => document.querySelectorAll('.glass-stage ' + s).length; return { axes: n('[data-chart="radar"] [data-axis]'), meters: n('[data-meter]'), lines: [...document.querySelectorAll('.glass-stage [data-chart="line"]')].map((c) => c.querySelectorAll('path[data-series]').length), days: [...document.querySelectorAll('.glass-stage [data-id="synapse"] [data-month]')].map((m) => m.textContent), weeks: [...document.querySelectorAll('.glass-stage [data-id="sector"] [data-month]')].map((m) => m.textContent), callouts: n('[data-callout]') }; })()`)) as { axes: number; meters: number; lines: number[]; days: string[]; weeks: string[]; callouts: number };
    expect(charts).toEqual({ axes: 8, meters: 3, lines: [3, 3], days: ['FRI', 'SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'], weeks: ['NOV 05', 'NOV 12', 'NOV 19', 'NOV 26', 'DEC 03', 'DEC 10'], callouts: 6 });

    // No line of type runs into its neighbour or off the stage. Lines slope with the glass, so each
    // is taken as the parallelogram it covers (its box through its own transform, drawn in by 1.5 px).
    const hits = (await page.evaluate(`(() => {
      const quads = [...document.querySelectorAll('.glass-stage text')].filter((n) => (n.textContent || '').trim() && !n.closest('[data-part="readout"]')).map((n) => {
        const b = n.getBBox(), m = n.getCTM(), k = 1.5;
        const at = (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
        return { s: n.textContent, q: [at(b.x + k, b.y + k), at(b.x + b.width - k, b.y + k), at(b.x + b.width - k, b.y + b.height - k), at(b.x + k, b.y + b.height - k)] };
      });
      const apart = (p, q) => [p, q].some((poly) => poly.some((a, i) => {
        const b = poly[(i + 1) % poly.length], nx = b[1] - a[1], ny = a[0] - b[0];
        const span = (pts) => pts.map(([x, y]) => x * nx + y * ny);
        const s = span(p), t = span(q);
        return Math.max(...s) <= Math.min(...t) || Math.max(...t) <= Math.min(...s);
      }));
      const out = [];
      for (const { s, q } of quads) if (q.some(([x, y]) => x < 0 || x > 1344 || y < 0 || y > 756)) out.push('off the stage: ' + s);
      for (let i = 0; i < quads.length; i++) for (let j = i + 1; j < quads.length; j++) if (!apart(quads[i].q, quads[j].q)) out.push(quads[i].s + ' | ' + quads[j].s);
      return out;
    })()`)) as string[];
    expect(hits).toEqual([]);

    // The WebGL layer adds light where the hologram and the bars are, and none to the corners of the band.
    const at = (x: number, y: number, w: number, h: number) => ({ x: st.x + x * st.k, y: st.y + y * st.k, width: w * st.k, height: h * st.k });
    const regions = { hologram: at(520, 300, 300, 160), bars: at(1056, 350, 172, 100), corner: at(8, 8, 40, 40) };
    const lit = { hologram: await luminance(page, regions.hologram), bars: await luminance(page, regions.bars), corner: await luminance(page, regions.corner) };
    await page.evaluate('window.__glass.setGl(false)');
    expect(lit.hologram - (await luminance(page, regions.hologram))).toBeGreaterThan(10);
    expect(lit.bars - (await luminance(page, regions.bars))).toBeGreaterThan(8);
    expect(Math.abs(lit.corner - (await luminance(page, regions.corner)))).toBeLessThan(2);
    await page.evaluate('window.__glass.setGl(true)');

    // The page under it is the one it always was.
    await see(page.getByRole('heading', { level: 1 }), exact('Metrics'));
    expect(await page.locator('.metrics .counts').first().locator('.count').count()).toBe(12);
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('the glass wears the site: its palette is the theme\'s tokens as the browser resolves them, and its type is the site\'s', async () => {
    const { page, errors } = await openGlass();
    // Each token of theme.css, resolved by the browser (it mixes them in oklab) and read back as a pixel.
    const live = (await page.evaluate(`(() => {
      const probe = document.createElement('i'); document.body.appendChild(probe);
      const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d', { willReadFrequently: true });
      const hex = (name) => { probe.style.color = 'var(--' + name + ')'; g.clearRect(0, 0, 1, 1); g.fillStyle = getComputedStyle(probe).color; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join(''); };
      const out = {}; for (const n of ['base', 'accent', 'bg', 'bg-raised', 'line', 'line-dim', 'text', 'text-dim', 'text-faint', 'accent-text', 'stage-exposed', 'stage-at-risk', 'stage-protected', 'stage-ready', 'stage-inconclusive']) out[n] = hex(n);
      probe.remove(); return out;
    })()`)) as Record<string, string>;
    expect(live).toEqual({ base: K.base, accent: K.accent, bg: K.bg, 'bg-raised': K.bgRaised, line: K.line, 'line-dim': K.lineDim, text: K.text, 'text-dim': K.textDim, 'text-faint': K.textFaint, 'accent-text': K.accentText, 'stage-exposed': K.exposed, 'stage-at-risk': K.accent, 'stage-protected': K.protected, 'stage-ready': K.ready, 'stage-inconclusive': K.textFaint });

    // What is drawn uses them: the key's dots are the stage colours of the tables below, the mark of the new is plain light.
    const drawn = (await page.evaluate(`({ dots: [...document.querySelectorAll('.glass-stage [data-key] circle')].map((c) => c.getAttribute('fill')), mark: document.querySelector('.glass-stage [data-new] path').getAttribute('stroke'), tag: [...document.querySelectorAll('.glass-stage text')].find((t) => t.textContent === 'QRL // METRICS').getAttribute('fill'), family: getComputedStyle(document.querySelector('.glass-stage text')).fontFamily, site: getComputedStyle(document.querySelector('.metrics h1')).fontFamily, room: getComputedStyle(document.querySelector('.glass-room')).backgroundImage })`)) as { dots: string[]; mark: string; tag: string; family: string; site: string; room: string };
    expect(drawn.dots).toEqual([K.ready, K.protected, K.accent, K.exposed, K.textFaint]);
    expect(drawn.mark).toBe(K.white);
    expect(drawn.tag).toBe(K.accentText);
    const stageColor = (id: string) => page.evaluate(`(() => { const i = document.createElement('i'); i.style.color = 'var(--stage-${id})'; document.body.appendChild(i); const c = getComputedStyle(i).color; i.remove(); return c; })()`);
    expect(await stageColor('exposed')).toBe('rgb(224, 90, 79)');
    // One typeface on the page: the site's. The one the instrument once carried is not fetched.
    expect(drawn.family).toBe(drawn.site);
    expect(drawn.family).toContain('Titillium Web');
    expect(drawn.room).toContain('radial-gradient');
    const fetched = (await page.evaluate(`[...performance.getEntriesByType('resource').map((e) => e.name), ...[...document.fonts].map((f) => f.family)].filter((s) => /rajdhani/i.test(s))`)) as string[];
    expect(fetched).toEqual([]);
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('the instruments answer the pointer: a bar gives its day, the radar its axis, a node its host', async () => {
    const { page, errors } = await openGlass();
    const { k } = await stage(page);
    const read = async (x: number, y: number): Promise<string[] | null> => {
      await page.mouse.move(x, y, { steps: 3 });
      await settle(page);
      return (await shown(page, 'readout')) ? words(page, '.glass-stage [data-part="readout"]') : null;
    };
    // Above a bar's label, inside its column.
    const tue = await centre(page, '.glass-stage [data-id="synapse"] [data-month="4"]');
    expect(await read(tue.x, tue.y - 40 * k)).toEqual(['TUE 08 DEC', 'PAGE VIEWS', 'SCAN PAGE', 'SCANS RUN', '86', '40', '32']);
    expect(await page.evaluate(`document.querySelector('.glass-stage [data-mark="bars"]').getAttribute('data-bar')`)).toBe('0:4');
    const week = await centre(page, '.glass-stage [data-id="sector"] [data-month="5"]');
    expect(await read(week.x + 4 * k, week.y - 50 * k)).toEqual(['WEEK TO 10 DEC', 'SCANS', 'HOSTS', 'REPORTS', '145', '110', '90']);
    // The radar is read by axis, a line chart point by point.
    const axis = await centre(page, '.glass-stage [data-chart="radar"] [data-axis="0"]');
    expect(await read(axis.x + 2 * k, axis.y)).toEqual(['TLS 1.3', 'ALL STUDIES', 'WEB', 'SAMPLE', '89.9%', '90.0%', '85.0%']);
    const band = await centre(page, '.glass-stage [data-chart="line"][data-id="right"] [data-x="4"]');
    expect(await read(band.x + 3 * k, band.y - 45 * k)).toEqual(['SCORE 75–84', 'SAMPLE', 'WEB', 'ALL STUDIES', '15.0%', '36.8%', '27.7%']);
    // A node is a host: stage, score, scans, and how long ago it was last scanned (a new scan, on this first visit).
    const b = await node(page, 'B');
    expect(await read(b.x + 1, b.y + 1)).toEqual(['HOST-05.EXAMPLE', 'STAGE', 'SCORE', 'SCANS', 'NEW SCAN', 'EXPOSED', '24', '56', '10H AGO']);
    const old = (await nodes(page)).find((n) => n.host === 'HOST-21.EXAMPLE')!;
    expect(await read(old.x + 1, old.y + 1)).toEqual(['HOST-21.EXAMPLE', 'STAGE', 'SCORE', 'SCANS', 'LAST SCAN', 'EXPOSED', '24', '40', '26H AGO']);
    // Off the instruments the readout closes.
    const st = await stage(page);
    expect(await read(st.x + 672 * k, st.y + 60 * k)).toBeNull();
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('a click on a host opens what its latest scan found, with links to its report on this site; Esc closes it', async () => {
    const { page, errors } = await openGlass();
    const all = await nodes(page);
    // The exposed host scanned ten hours before the figures were read: the second latest, on the second seat.
    const a = all.find((n) => n.host === 'HOST-05.EXAMPLE')!;
    expect(a.id).toBe('B');
    await page.mouse.click(a.x, a.y);
    await settle(page);
    expect(await shown(page, 'panel')).toBe(true);
    const said = (await page.evaluate(`(() => { const g = document.querySelector('.glass-stage [data-part="panel"]'); const all = (kind) => [...g.querySelectorAll('[data-panel="' + kind + '"]')].map((t) => t.textContent); const keys = all('key'), values = all('value'); return { title: all('title')[0], stage: all('stage')[0], score: all('score')[0], rows: Object.fromEntries(values.map((v, i) => [keys[i], v])), next: all('next').join(' '), links: [...g.querySelectorAll('[data-panel-link]')].map((l) => [l.textContent, l.getAttribute('href'), l.getAttribute('target')]) }; })()`)) as { title: string; stage: string; score: string; rows: Record<string, string>; next: string; links: string[][] };
    expect(said.title).toBe('HOST-05.EXAMPLE');
    expect(said.stage).toBe('EXPOSED');
    expect(said.score).toBe('SCORE 24 / 100');
    expect(said.rows['TLS 1.3']).toBe('NO');
    expect(said.rows['CERTIFICATE']).toBe('RSA-2048 // EXAMPLE ISSUING CA R1');
    expect(said.rows['LAST SCAN']).toBe('10 DEC 13:41 UTC');
    expect(Object.keys(said.rows).length).toBe(12);
    expect(said.next).toBe('Enable TLS 1.3');
    expect(said.links).toEqual([
      ['OPEN REPORT ↗', '/r/demo-exposed', '_blank'],
      ['PDF ↗', '/api/report/demo-exposed.pdf', '_blank'],
    ]);
    // Nothing in the panel leaves its plate.
    const inside = (await page.evaluate(`(() => { const g = document.querySelector('.glass-stage [data-part="panel"]'); const p = g.querySelector('path').getBoundingClientRect(); return [...g.querySelectorAll('text')].every((t) => { const r = t.getBoundingClientRect(); return r.left > p.left && r.right < p.right && r.top > p.top && r.bottom < p.bottom; }); })()`)) as boolean;
    expect(inside).toBe(true);
    expect(await shown(page, 'callouts')).toBe(false);
    await page.keyboard.press('Escape');
    await settle(page);
    expect(await shown(page, 'panel')).toBe(false);
    expect(await shown(page, 'callouts')).toBe(true);
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('a plain wheel scrolls the page; a pinch or Ctrl + wheel zooms the hologram about the pointer, and the control puts it back', async () => {
    const { page, errors } = await openGlass();
    const g = await node(page, 'G');
    await page.mouse.move(g.x, g.y);
    await settle(page);
    // The page is longer than the window: the wheel must stay the reader's way down it.
    await page.mouse.wheel(0, 300);
    await settle(page);
    expect(await page.evaluate('window.scrollY')).toBeGreaterThan(200);
    expect((await view(page)).z).toBe(1);
    // Scrolled past, the glass stops drawing; back in view it goes on.
    const frames = () => page.evaluate('window.__glass.frames()') as Promise<number>;
    await page.evaluate('window.scrollTo(0, 2000)');
    await page.waitForTimeout(300);
    const resting = await frames();
    await page.waitForTimeout(300);
    expect(await frames()).toBe(resting);
    await page.evaluate('window.scrollTo(0, 0)');
    await page.waitForTimeout(300);
    expect(await frames()).toBeGreaterThan(resting);

    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -30);
    await page.keyboard.up('Control');
    await settle(page);
    const z = Math.exp(30 * 0.012);
    expect((await view(page)).z).toBeCloseTo(z, 3);
    expect(await page.evaluate('window.scrollY')).toBe(0);
    // The node under the pointer stays (but for its idle bob, calmed as the view closes in).
    const g1 = await node(page, 'G');
    expect(Math.hypot(g1.x - g.x, g1.y - g.y)).toBeLessThan(4);
    expect(await page.locator('.glass-stage [data-zoom="reset"] text').textContent()).toBe(`${z.toFixed(1)}×`);
    expect(await shown(page, 'callouts')).toBe(false);

    // The buttons: in once more, then back to the whole hologram.
    const plus = await centre(page, '.glass-stage [data-zoom="in"] rect');
    await page.mouse.click(plus.x, plus.y);
    await settle(page);
    expect((await view(page)).z).toBeCloseTo(z * 1.6, 3);
    const reset = await centre(page, '.glass-stage [data-zoom="reset"] rect');
    await page.mouse.click(reset.x, reset.y);
    await settle(page);
    expect((await view(page)).z).toBe(1);
    const g2 = await node(page, 'G');
    expect(Math.hypot(g2.x - g.x, g2.y - g.y)).toBeLessThan(0.5);
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('the hosts scanned since the last visit carry a mark, the latest scan is the largest node, and a stage picked in the key seats its hosts alone', async () => {
    const { page, errors } = await openGlass();
    const named = async () => (await nodes(page)).filter((n) => n.host);
    const hosts = async () => (await named()).map((n) => n.host).sort();
    const marks = () => page.evaluate(`[...document.querySelectorAll('.glass-stage [data-new]')].map((g) => { const r = g.getBoundingClientRect(); return { id: g.getAttribute('data-new'), x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, shown: g.getAttribute('opacity') !== '0' }; })`) as Promise<{ id: string; x: number; y: number; w: number; shown: boolean }[]>;
    const key = (id: string) => page.locator(`.glass-stage [data-key="${id}"]`);
    const note = () => page.locator('.glass-stage [data-part="key"] [data-note]').textContent();
    const { k } = await stage(page);

    // A first visit: the last 24 hours count. Six hosts, each with the mark about its node.
    expect((await named()).length).toBe(35);
    const fresh = (await named()).filter((n) => n.fresh);
    expect(fresh.map((n) => n.host).sort()).toEqual(['HOST-01.EXAMPLE', 'HOST-03.EXAMPLE', 'HOST-05.EXAMPLE', 'HOST-09.EXAMPLE', 'HOST-13.EXAMPLE', 'HOST-17.EXAMPLE']);
    const drawn = await marks();
    expect(drawn.map((m) => m.id).sort()).toEqual(fresh.map((n) => n.id).sort());
    for (const m of drawn) {
      const n = fresh.find((f) => f.id === m.id)!;
      expect(Math.hypot(m.x - n.x, m.y - n.y)).toBeLessThan(1.5);
      // Wider than the node's core, so the node shows inside it.
      expect(m.w).toBeGreaterThan(n.r * k * 2);
      expect(m.shown).toBe(true);
    }
    expect(await note()).toBe('6 NEW IN THE LAST 24 H // LATEST SCANS LARGEST // CLICK A STAGE FOR ITS HOSTS');
    // The latest scan is the largest node, and the callouts name the six latest: the six new ones.
    expect([...(await named())].sort((p, q) => q.r - p.r)[0].host).toBe('HOST-01.EXAMPLE');
    expect((await page.evaluate(`[...document.querySelectorAll('.glass-stage [data-callout]')].map((g) => g.querySelector('text').textContent).sort()`)) as string[]).toEqual(fresh.map((n) => n.host!).sort());
    expect(await key('exposed').textContent()).toBe('EXPOSED19');
    expect(await key('new').textContent()).toBe('NEW6');

    // EXPOSED in the key: the exposed hosts alone, two of them new.
    await key('exposed').click();
    await settle(page);
    expect(await hosts()).toEqual(['HOST-05.EXAMPLE', 'HOST-13.EXAMPLE', 'HOST-21.EXAMPLE', 'HOST-29.EXAMPLE', 'HOST-37.EXAMPLE']);
    expect(await key('exposed').getAttribute('aria-pressed')).toBe('true');
    expect(await key('ready').getAttribute('aria-pressed')).toBe('false');
    expect(await note()).toBe('EXPOSED: THE 5 LATEST OF 19 HOSTS // CLICK EXPOSED AGAIN FOR EVERY STAGE');
    expect(await page.locator('.glass-stage [data-callout]').count()).toBe(5);
    expect((await marks()).length).toBe(2);
    // A host there opens its findings as anywhere.
    const first = (await named()).find((n) => n.host === 'HOST-05.EXAMPLE')!;
    expect(first.id).toBe('A');
    await page.mouse.click(first.x, first.y);
    await settle(page);
    expect(await shown(page, 'panel')).toBe(true);
    expect(await page.locator('.glass-stage [data-panel="title"]').textContent()).toBe('HOST-05.EXAMPLE');

    // Another entry takes its place and puts the panel away: the hosts that gave no answer had no seat before.
    await key('unreachable').click();
    await settle(page);
    expect(await shown(page, 'panel')).toBe(false);
    expect(await hosts()).toEqual(['HOST-08.EXAMPLE', 'HOST-16.EXAMPLE', 'HOST-24.EXAMPLE', 'HOST-32.EXAMPLE', 'HOST-40.EXAMPLE']);
    expect(await key('exposed').getAttribute('aria-pressed')).toBe('false');
    expect((await marks()).length).toBe(0);
    // The same entry again: the latest of every stage.
    await key('unreachable').click();
    await settle(page);
    expect((await named()).length).toBe(35);
    // NEW: the new ones alone. By keyboard, and Esc steps back out.
    await key('new').focus();
    await page.keyboard.press('Enter');
    await settle(page);
    expect(await hosts()).toEqual(fresh.map((n) => n.host).sort());
    expect(await note()).toBe('NEW: 6 HOSTS SCANNED IN THE LAST 24 H // CLICK NEW AGAIN FOR EVERY STAGE');
    expect(await page.evaluate(`document.activeElement && document.activeElement.getAttribute('data-key')`)).toBe('new');
    await page.keyboard.press('Escape');
    await settle(page);
    expect((await named()).length).toBe(35);

    // Zoomed, a mark whose node has left the lens is put away with it.
    const far = fresh.find((n) => n.id === 'V')!;
    const near = fresh.find((n) => n.id === 'B')!;
    await page.mouse.move(near.x, near.y);
    await page.keyboard.down('Control');
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -40);
    await page.keyboard.up('Control');
    await settle(page);
    const zoomed = await marks();
    expect(zoomed.find((m) => m.id === near.id)!.shown).toBe(true);
    expect(zoomed.find((m) => m.id === far.id)!.shown).toBe(false);

    // What was shown is kept in this browser, for the next visit to compare with.
    const at = Date.parse('2026-12-10T23:41:07.000Z');
    const kept = JSON.parse((await page.evaluate(`localStorage.getItem('qrl.glass.visit')`)) as string) as { since: number | null; seen: number };
    expect(kept).toMatchObject({ since: null, seen: at });
    // A later visit: the figures last shown were counted twelve hours before these, two hours of wall clock ago.
    await page.evaluate(`localStorage.setItem('qrl.glass.visit', JSON.stringify({ since: null, seen: ${at - 12 * 3_600_000}, at: Date.now() - 2 * 3600000 }))`);
    await page.reload();
    await ready(page);
    expect((await named()).filter((n) => n.fresh).map((n) => n.host).sort()).toEqual(['HOST-01.EXAMPLE', 'HOST-05.EXAMPLE', 'HOST-09.EXAMPLE']);
    expect((await marks()).length).toBe(3);
    expect(await note()).toBe('3 NEW SINCE 10 DEC 11:41 UTC // LATEST SCANS LARGEST // CLICK A STAGE FOR ITS HOSTS');
    // A reload within the same visit keeps comparing with the same moment.
    await page.reload();
    await ready(page);
    expect((await marks()).length).toBe(3);
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('new figures redraw the instruments in place and keep an open panel open', async () => {
    const { page, errors } = await openGlass();
    const a = await node(page, 'B');
    await page.mouse.click(a.x, a.y);
    await settle(page);
    await page.evaluate(`(async () => { const { demoGlass } = await import('/src/glass/demo.ts'); const d = demoGlass(); d.generatedAt = '2026-12-11T00:05:00.000Z'; d.totals.scans = 512; d.hosts[4].score = 31; window.__glass.update(d); })()`);
    await settle(page);
    const all = await words(page);
    expect(all).toContain('11 DEC // 00:05 UTC');
    expect(all).toContain('512 SCANS // 200 HOSTS');
    expect(all.filter((t) => t === 'QRL // METRICS').length).toBe(1);
    expect(await shown(page, 'panel')).toBe(true);
    expect(await page.locator('.glass-stage [data-panel="score"]').textContent()).toBe('SCORE 31 / 100');
    expect(errors).toEqual([]);
    await page.context().close();
  });

  test('on a phone the view starts with its title and the glass is neither drawn nor fetched; leaving the view takes the glass down', async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
    const phone = await context.newPage();
    const asked: string[] = [];
    phone.on('request', (r) => asked.push(r.url()));
    await phone.goto(`${vite.url}/metrics?demo=1&still=1`);
    await see(phone.getByRole('heading', { level: 1 }), exact('Metrics'));
    await see(phone.getByTestId('metric-scans'), /\d/);
    expect(await phone.locator('.glass-stage').count()).toBe(0);
    expect(await phone.getByTestId('glass').isVisible()).toBe(false);
    expect(asked.filter((u) => /\/glass\/(mount|holo)|three/.test(u))).toEqual([]);
    expect(await phone.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBeLessThanOrEqual(0);
    await context.close();

    const { page, errors } = await openGlass();
    expect(await page.locator('.glass-stage canvas').count()).toBe(1);
    await page.locator('.brand').click();
    await see(page.getByRole('heading', { level: 1 }));
    expect(await page.locator('.glass-stage').count()).toBe(0);
    expect(await page.getByTestId('glass').count()).toBe(0);
    expect(await page.evaluate('typeof window.__glass')).toBe('undefined');
    await page.waitForTimeout(200);
    expect(errors).toEqual([]);
    await page.context().close();
  });
});
