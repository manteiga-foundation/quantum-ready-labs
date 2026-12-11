// Figures that cost many rows to count and change seldom, kept with the moment they were counted.
//
// D1 bills every row a statement reads, and the free allowance is five million a day for the whole
// account. A study's population is thousands of hosts that change a few times a year; counting
// them on every view of the metrics spent the allowance the public scanner also lives on
// (11 December 2026). A kept figure is one row to read. To count everything again at once:
// `wrangler d1 execute qrl --remote --command "DELETE FROM kept"`.

/** The slice of D1 this module uses (the tests run the same statements against SQLite). */
export interface KeptDb {
  prepare(sql: string): { bind(...values: (string | number)[]): { all<T>(): Promise<{ results: T[] }>; run(): Promise<unknown> } };
}

const DAY = 86_400_000;

/**
 * The kept figure under `key` if it was counted less than `maxAge` ago, else `count()`, which is
 * then kept. With `today`, a figure counted on another UTC day is counted again whatever its age
 * (for figures laid out by day).
 */
export async function kept<T>(db: KeptDb, key: string, maxAge: number, now: number, count: () => Promise<T>, today = false): Promise<T> {
  const row = (await db.prepare('SELECT value, at FROM kept WHERE key = ?').bind(key).all<{ value: string; at: number }>()).results[0];
  if (row && now >= row.at && now - row.at < maxAge && (!today || Math.floor(row.at / DAY) === Math.floor(now / DAY))) return JSON.parse(row.value) as T;
  const value = await count();
  // A figure that could not be kept is still the figure: the next call counts it again.
  await db
    .prepare('INSERT INTO kept (key, value, at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, at = excluded.at')
    .bind(key, JSON.stringify(value), now)
    .run()
    .catch(() => undefined);
  return value;
}
