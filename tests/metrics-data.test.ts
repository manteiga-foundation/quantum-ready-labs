import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';
import { walks } from './d1';

// What the private metrics view costs to answer. The Worker itself runs here, against SQLite with
// the real schema, and every statement it prepares is explained: D1 bills each row read, and a
// statement that walks the scans table reads all of it, studies included, to count a few hundred rows.

interface Edge {
  fetch(request: Request, env: unknown, ctx: unknown): Promise<Response>;
}

async function edge() {
  const db = new Database(':memory:');
  db.exec(readFileSync(import.meta.dir + '/../worker/schema.sql', 'utf8'));
  const insert = db.query("INSERT INTO scans (id, host, port, stage, score, ms, created_at, result, client, cache_hit) VALUES (?, ?, 443, ?, ?, 120, ?, '{}', ?, 0)");
  const now = Date.now();
  insert.run('w1', 'a.example', 'protected', 85, now - 3_600_000, 'web');
  insert.run('w2', 'b.example', 'exposed', 24, now - 7_200_000, 'web');
  insert.run('s1', 'bank-1.example', 'ready', 95, now - 86_400_000, 'study:sample-2026q4');
  insert.run('s2', 'bank-2.example', 'at-risk', 45, now - 86_400_000, 'study:sample-2026q4');
  const asked: string[] = [];
  const statement = (sql: string, values: (string | number)[] = []): unknown => ({
    bind: (...v: (string | number)[]) => statement(sql, v),
    all: async () => ({ results: db.query(sql).all(...values) }),
    first: async () => db.query(sql).get(...values) ?? null,
    run: async () => void db.query(sql).run(...values),
  });
  const env = { DB: { prepare: (sql: string) => (asked.push(sql), statement(sql)) } };
  // The module names Workers types, which this side of the repository does not load: imported by path.
  const path = `${import.meta.dir}/../worker/src/index.ts`;
  const worker = ((await import(path)) as { default: Edge }).default;
  const get = (): Promise<Response> => worker.fetch(new Request('http://localhost/api/metrics'), env, { waitUntil() {}, passThroughOnException() {} });
  return { db, asked, insert, get, now };
}

test('the metrics view is answered without walking the scans table', async () => {
  const { db, asked, get } = await edge();
  const res = await get();
  expect(res.status).toBe(200);
  const body = (await res.json()) as { totals: { allScans: number }; hosts: unknown[]; studies: { study: string; hosts: number }[] };
  expect(body.totals.allScans).toBe(2);
  expect(body.hosts.length).toBe(2);
  expect(body.studies).toMatchObject([{ study: 'sample-2026q4', hosts: 2 }]);
  expect(asked.filter((sql) => /FROM scans/.test(sql)).length).toBeGreaterThan(8);
  expect(asked.flatMap((sql) => walks(db, sql, ['scans', 's', 'm', 'c']))).toEqual([]);
});

test('the studies table is counted once and kept six hours: a study is thousands of rows that change a few times a year', async () => {
  const { asked, insert, get, now } = await edge();
  const studies = (): number => asked.filter((sql) => sql.includes("'study:")).length;
  await get();
  expect(studies()).toBe(1);
  insert.run('s3', 'bank-3.example', 'ready', 95, now, 'study:sample-2026q4');
  const again = (await (await get()).json()) as { studies: { hosts: number }[] };
  expect(studies()).toBe(1);
  expect(again.studies[0].hosts).toBe(2);
});
