// The step after a result: one report covering every public host of the organization, for a work
// email. This file holds the rule for when the page offers it; the request itself is api.ts's
// requestOrgReport, and the edge's side is worker/src/org-requests.ts.

import type { Stage } from '../../engine/assess';

/** Offered under any assessed result for a host name. An address has no organization to look up,
 *  and a host that did not answer gives the report nowhere to start. */
export function offersOrgReport(host: string | null, stage: Stage): boolean {
  if (!host || stage === 'unreachable') return false;
  const isAddress = host.includes(':') || /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  return !isAddress;
}
