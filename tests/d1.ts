import type { Database } from 'bun:sqlite';

/**
 * The steps of a statement's plan that walk a whole table (or the whole of one of its indexes)
 * instead of seeking into it. D1 bills every row read, so on a table that grows a walk is a cost
 * that grows with it. `tables` are the names or aliases to watch.
 */
export function walks(db: Database, sql: string, tables: string[]): string[] {
  const slots = Array((sql.match(/\?/g) ?? []).length).fill(1) as number[];
  const plan = db.query(`EXPLAIN QUERY PLAN ${sql}`).all(...slots) as { detail: string }[];
  const names = new Set(tables);
  return plan.map((step) => step.detail).filter((detail) => detail.startsWith('SCAN ') && names.has(detail.split(' ')[1]));
}
