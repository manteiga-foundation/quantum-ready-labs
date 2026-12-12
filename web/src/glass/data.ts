// The figures the glass shows, as the edge returns them (`GET /api/metrics?glass=1`, behind Access
// with the rest of the metrics). Types and one constant only: the Worker and the tests import this
// file, so nothing here may touch the DOM.

/** The hologram has this many nodes, so the edge returns this many hosts of each stage (tests pin it to the graph). */
export const SEATS = 35;

export type CheckId = 'tls13' | 'hybrid' | 'noRsa' | 'trusted' | 'shortCert' | 'ecdsa' | 'h2' | 'noTls12';

/** The latest fresh result of every host of one population. */
export interface Population {
  label: string;
  hosts: number;
  /** Hosts that answered and were given a stage. The checks and the bands count these. */
  assessed: number;
  stages: Record<string, number>;
  checks: Record<CheckId, number>;
  /** Hosts by score, eleven bands: round(score / 10). */
  bands: number[];
}

/** What the latest fresh scan of a host found. Null where the scan could not tell. */
export interface HostDetail {
  /** Id of that scan: its report is at /r/<id>. */
  id: string;
  port: number;
  address: string | null;
  ms: number | null;
  firstAt: string;
  tls13: boolean | null;
  tls12: boolean | null;
  rsaKeyTransport: boolean | null;
  /** Hybrid post-quantum groups the server accepted. */
  hybrid: string[];
  protocol: string | null;
  cipher: string | null;
  alpn: string | null;
  subject: string | null;
  issuer: string | null;
  /** Leaf key, as in RSA-2048. */
  key: string | null;
  notBefore: string | null;
  notAfter: string | null;
  trusted: boolean | null;
  verdict: string;
  nextStep: string;
}

export interface GlassHost {
  host: string;
  stage: string;
  score: number;
  scans: number;
  /** The last scan of any kind, cached answers included. */
  lastAt: string;
  detail?: HostDetail;
}

export interface GlassData {
  generatedAt: string;
  /** The public scanner to date. */
  totals: { scans: number; hosts: number; failures: number; downloads: number; opens: number; views: number; requests: number; medianScore: number };
  /** Organic use of the public scanner, and two study populations (which two is the deployment's setting). */
  populations: { web: Population; studies: [Population, Population] };
  /** The last seven days, oldest first (UTC, as everywhere in the metrics view). */
  days: { date: string; views: number; scanViews: number; scans: number; hosts: number }[];
  /** The last seven weeks, oldest first; `end` is the last day of each. Stage counts are of scans. */
  weeks: { end: string; scans: number; hosts: number; downloads: number; ready: number; protected: number; atRisk: number; exposed: number }[];
  /** Scans by stage before the first of those weeks. */
  before: { ready: number; protected: number; atRisk: number; exposed: number };
  /** Hosts tested through the public scanner, latest scan first: of each stage its latest, no more than SEATS. */
  hosts: GlassHost[];
}
