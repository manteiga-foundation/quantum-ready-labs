import { expect, test } from 'bun:test';
import { lastVisit, type Kept } from '../web/src/glass/since';

// "New since I last looked": what the glass compares the figures with. A visit is one sitting; it
// ends when the glass has not been shown for half an hour, and the next one compares with the
// figures the last one showed. Kept in the browser, nowhere else.

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.parse('2026-12-11T14:00:00.000Z');
const iso = (ms: number): string => new Date(ms).toISOString();
const shelf = (): Kept & { size(): number } => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), size: () => m.size };
};

test('the first visit has nothing to compare with, and stays one visit while the glass is being looked at', () => {
  const s = shelf();
  expect(lastVisit(s, T0, iso(T0 - 2 * MIN))).toBeNull();
  // A reload five minutes on, and the refresh every fifteen minutes while the tab is in front.
  expect(lastVisit(s, T0 + 5 * MIN, iso(T0 - 2 * MIN))).toBeNull();
  expect(lastVisit(s, T0 + 20 * MIN, iso(T0 + 20 * MIN))).toBeNull();
  expect(lastVisit(s, T0 + 35 * MIN, iso(T0 + 35 * MIN))).toBeNull();
  expect(s.size()).toBe(1);
});

test('the next visit compares with the figures the last one showed, and keeps doing so until it ends', () => {
  const s = shelf();
  lastVisit(s, T0, iso(T0 - 2 * MIN));
  lastVisit(s, T0 + 15 * MIN, iso(T0 + 15 * MIN));
  // The next morning.
  const morning = T0 + 20 * HOUR;
  expect(lastVisit(s, morning, iso(morning))).toBe(T0 + 15 * MIN);
  expect(lastVisit(s, morning + MIN, iso(morning))).toBe(T0 + 15 * MIN);
  expect(lastVisit(s, morning + 16 * MIN, iso(morning + 16 * MIN))).toBe(T0 + 15 * MIN);
  // Half an hour without the glass ends the visit: the one after compares with what this one showed last.
  expect(lastVisit(s, morning + 3 * HOUR, iso(morning + 3 * HOUR))).toBe(morning + 16 * MIN);
});

test('figures counted before the ones already shown do not move the mark back', () => {
  const s = shelf();
  lastVisit(s, T0, iso(T0));
  lastVisit(s, T0 + MIN, iso(T0 - 10 * MIN));
  expect(lastVisit(s, T0 + 5 * HOUR, iso(T0 + 5 * HOUR))).toBe(T0);
});

test('a browser that keeps nothing, or keeps something unreadable, is a first visit and no error', () => {
  expect(lastVisit(null, T0, iso(T0))).toBeNull();
  const refuses: Kept = {
    getItem: () => {
      throw new Error('denied');
    },
    setItem: () => {
      throw new Error('denied');
    },
  };
  expect(lastVisit(refuses, T0, iso(T0))).toBeNull();
  const s = shelf();
  s.setItem('qrl.glass.visit', 'not json');
  expect(lastVisit(s, T0, iso(T0))).toBeNull();
  expect(lastVisit(s, T0 + 2 * HOUR, iso(T0 + 2 * HOUR))).toBe(T0);
});
