import { useEffect, useState } from 'react';
import { STAGE_LABEL } from '../../../engine/assess';
import { loadMetrics } from '../api';
import { Panel } from '../components/Panel';
import { HostsTable } from '../components/HostsTable';
import type { MetricsData, OrgRequestView } from '../fixtures';

const STAGES = ['exposed', 'at-risk', 'protected', 'ready'] as const;

export function Metrics() {
  const [data, setData] = useState<MetricsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    loadMetrics().then((d) => ('error' in d ? setError(d.error) : setData(d)));
  }, []);

  if (error) {
    return (
      <main className="metrics">
        <h1>Metrics</h1>
        <p className="alert" role="alert">
          {error}
        </p>
      </main>
    );
  }
  if (!data) {
    return (
      <main className="metrics">
        <h1>Metrics</h1>
        <p className="notice">Loading.</p>
      </main>
    );
  }

  const last = data.days.at(-1)!;
  // Over the 30 days: the share of assessed scans that landed Protected or Ready, and the share answered from cache.
  const staged = data.days.reduce((t, d) => t + (d.stages.exposed ?? 0) + (d.stages['at-risk'] ?? 0) + (d.stages.protected ?? 0) + (d.stages.ready ?? 0), 0);
  const good = data.days.reduce((t, d) => t + (d.stages.protected ?? 0) + (d.stages.ready ?? 0), 0);
  const goodShare = staged ? Math.round((good / staged) * 100) : 0;
  const repeat = data.totals.scans ? Math.round((data.totals.cacheHits / data.totals.scans) * 100) : 0;
  const maxScans = Math.max(...data.days.map((d) => d.scans));
  const share = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
  const protectedShareFirst = share(data.days[0].stages.protected + data.days[0].stages.ready, data.days[0].scans - data.days[0].failures);
  const protectedShareLast = share(last.stages.protected + last.stages.ready, last.scans - last.failures);

  return (
    <main className="metrics">
      <div>
        <h1>Metrics</h1>
        <p className="notice">
          Private. Daily aggregates for the last 30 days; nothing about who scanned beyond country and web or CLI. Generated {new Date(data.generatedAt).toUTCString()}.
        </p>
      </div>

      <section className="section">
        <h2>Use</h2>
        <div className="counts">
          <Count label="Scans" value={data.totals.allScans ?? data.totals.scans} testId="metric-scans" />
          <Count label="Unique hosts" value={data.totals.hosts} testId="metric-hosts" />
          <Count label="Scans, 30 days" value={data.totals.scans} testId="metric-scans-30d" />
          <Count label="Shared links opened" value={data.totals.sharedOpens} />
          <Count label="Reports downloaded" value={data.totals.pdfDownloads ?? 0} testId="metric-pdfs" />
          <Count label="Failures, 30 days" value={data.totals.failures} />
          <Count label="Scans today" value={last.scans} />
          <Count label="Protected or ready, 30 days" value={`${goodShare}%`} testId="metric-share" />
          <Count label="Median score, 30 days" value={data.totals.medianScore ?? 0} />
          <Count label="Repeat tests" value={`${repeat}%`} />
          <Count label="Countries, 30 days" value={data.totals.countries ?? 0} />
          <Count label="Report requests" value={data.totals.subscriptions ?? (data.subscriptions ?? []).length} />
        </div>
      </section>

      <section className="section">
        <h2>Readiness over time</h2>
        <p className="notice">
          Hosts protected or ready: {protectedShareFirst}% thirty days ago, {protectedShareLast}% today. Bars are scans per day by stage.
        </p>
        <div className="trend" role="img" aria-label="Scans per day by stage, last 30 days">
          {data.days.map((d) => (
            <div key={d.date} className="day" data-testid="trend-day" title={`${d.date}: ${d.scans} scans`}>
              {STAGES.map((s) => (
                <div key={s} className="seg" style={{ height: `${(d.stages[s] / maxScans) * 100}%`, background: `var(--stage-${s})` }} />
              ))}
            </div>
          ))}
        </div>
        <div className="legend">
          {STAGES.map((s) => (
            <span key={s}>
              <span className="swatch" style={{ background: `var(--stage-${s})` }} />
              {STAGE_LABEL[s]}
            </span>
          ))}
        </div>
      </section>

      {data.visits && (
        <section className="section">
          <h2>Visits</h2>
          <p className="notice">
            Page views counted by the page itself: no cookie, no address, the view and not the host. {data.visits.total.toLocaleString('en-US')} in thirty days, {(data.visits.days.at(-1)?.visits ?? 0).toLocaleString('en-US')} today; bars are visits per day. Scans an ad brought, for Google Ads: <a href="/api/metrics?conversions=csv">Google Ads click file</a>, <a href="/api/metrics?conversions=json">Data Manager events</a> (last 90 days).
          </p>
          <div className="counts">
            <Count label="Visits, 30 days" value={data.visits.total} testId="metric-visits" />
            <Count label="Visits today" value={data.visits.days.at(-1)?.visits ?? 0} />
            <Count label="Scans per 100 visits" value={share(data.totals.scans, data.visits.total)} />
            <Count label="Desktop / mobile" value={`${data.visits.devices.desktop.toLocaleString('en-US')} / ${data.visits.devices.mobile.toLocaleString('en-US')}`} testId="visit-devices" />
          </div>
          <div className="trend visits" role="img" aria-label="Visits per day, last 30 days">
            {data.visits.days.map((d) => (
              <div key={d.date} className="day" data-testid="visit-day" title={`${d.date}: ${d.visits} visits`}>
                <div className="seg" style={{ height: `${(d.visits / Math.max(1, ...data.visits!.days.map((x) => x.visits))) * 100}%`, background: 'var(--accent)' }} />
              </div>
            ))}
          </div>
          <div className="cards">
            <Panel>
              <h3>Pages</h3>
              <ul>
                {data.visits.pages.map((p) => (
                  <li key={p.page} data-testid="visit-page">
                    {p.page}: {p.visits}
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel>
              <h3>Referrers</h3>
              <ul>
                {data.visits.referrers.map((r) => (
                  <li key={r.source} data-testid="visit-source">
                    {r.source}: {r.visits}
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel>
              <h3>Campaigns (utm_source)</h3>
              <ul>
                {data.visits.sources.map((s) => (
                  <li key={s.source}>
                    {s.source}: {s.visits}
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel>
              <h3>Keywords (utm_term)</h3>
              <ul>
                {(data.visits.terms ?? []).map((t) => (
                  <li key={t.term} data-testid="visit-term">
                    {t.term}: {t.visits}
                  </li>
                ))}
                {!data.visits.terms?.length && <li>None yet</li>}
              </ul>
            </Panel>
          </div>
        </section>
      )}

      <section className="section">
        <h2>Organization report requests</h2>
        <p className="notice">
          Addresses left under a result, asking for one report on every public host of the organization. Nothing is sent by the site: each is prepared and answered by hand, within two business days. <span className="mono" data-testid="metric-org-requests">{(data.orgRequests ?? []).length}</span> so far.
        </p>
        <div className="table-wrap">
          <table className="table org-requests">
            <thead>
              <tr>
                <th>Email</th>
                <th>Host</th>
                <th>Result</th>
                <th className="optional">Came from</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {(data.orgRequests ?? []).map((r, i) => (
                <tr key={`${r.email}-${r.host}-${i}`} data-testid="org-request-row">
                  <td>
                    <div className="mono" data-testid="org-email">
                      <a href={`mailto:${r.email}`}>{r.email}</a>
                    </div>
                    <div data-testid="org-kind" className={`org-sub org-kind-${r.kind}`}>
                      {ORG_KIND[r.kind]}
                    </div>
                  </td>
                  <td className="mono">{r.scanId ? <a href={`/r/${r.scanId}`}>{r.host}</a> : r.host}</td>
                  <td className="mono org-result" data-testid="org-result" style={r.stage && r.stage in STAGE_LABEL ? { color: `var(--stage-${r.stage})` } : undefined}>
                    {r.stage && r.stage in STAGE_LABEL ? `${STAGE_LABEL[r.stage as keyof typeof STAGE_LABEL]} ${r.score ?? ''}` : <span className="dim">not kept</span>}
                  </td>
                  <td className="optional dim" data-testid="org-from">
                    <div>{r.source ? `${r.source}${r.term ? ` · ${r.term}` : ''}` : 'Direct'}</div>
                    <div className="org-sub">
                      {r.country || '-'} · {r.locale}
                    </div>
                  </td>
                  <td className="dim org-when">{r.createdAt.slice(0, 16).replace('T', ' ')}</td>
                </tr>
              ))}
              {(data.orgRequests ?? []).length === 0 && (
                <tr>
                  <td colSpan={5} className="dim">
                    No requests yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section">
        <h2>Hosts tested</h2>
        <HostsTable hosts={data.hosts} generatedAt={data.generatedAt} />
      </section>

      <section className="section">
        <h2>Studies</h2>
        <p className="notice">Named populations scanned by the maintainer. Kept apart from organic use: nothing above counts them.</p>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Study</th>
                <th>Hosts</th>
                <th>Exposed</th>
                <th>At risk</th>
                <th>Protected</th>
                <th>Ready</th>
                <th>Scanned</th>
              </tr>
            </thead>
            <tbody>
              {(data.studies ?? []).map((st) => (
                <tr key={st.study} data-testid="study-row">
                  <td className="mono">{st.study}</td>
                  <td className="mono">{st.hosts}</td>
                  <td className="mono" style={{ color: 'var(--stage-exposed)' }}>{st.stages.exposed}</td>
                  <td className="mono" style={{ color: 'var(--stage-at-risk)' }}>{st.stages['at-risk']}</td>
                  <td className="mono" style={{ color: 'var(--stage-protected)' }}>{st.stages.protected}</td>
                  <td className="mono" style={{ color: 'var(--stage-ready)' }}>{st.stages.ready}</td>
                  <td className="dim">{st.lastAt.slice(0, 10)}</td>
                </tr>
              ))}
              {(data.studies ?? []).length === 0 && (
                <tr>
                  <td colSpan={7} className="dim">
                    No studies yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section">
        <h2>Quarterly report requests</h2>
        <p className="notice">
          Emails left in the Download dialog. Stored only; nothing has been sent and no quarterly job exists yet. <span className="mono" data-testid="metric-subscriptions">{(data.subscriptions ?? []).length}</span> so far.
        </p>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Email</th>
                <th>Host</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {(data.subscriptions ?? []).map((r, i) => (
                <tr key={`${r.email}-${i}`} data-testid="subscription-row">
                  <td className="mono">{r.email}</td>
                  <td className="mono">{r.host}</td>
                  <td className="dim">{r.createdAt.slice(0, 16).replace('T', ' ')}</td>
                </tr>
              ))}
              {(data.subscriptions ?? []).length === 0 && (
                <tr>
                  <td colSpan={3} className="dim">
                    No requests yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section">
        <h2>Health</h2>
        <div className="counts">
          <Count label="Probe time p50, today" value={`${last.p50} ms`} />
          <Count label="Probe time p95, today" value={`${last.p95} ms`} />
          <Count label="Failure rate, today" value={`${share(last.failures, last.scans)}%`} />
        </div>
      </section>

      <section className="section">
        <h2>Failures</h2>
        <p className="notice">Last 30 days, by reason.</p>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Reason</th>
                <th>Count</th>
              </tr>
            </thead>
            <tbody>
              {data.failures.map((f) => (
                <tr key={f.reason}>
                  <td>{f.reason}</td>
                  <td className="mono">{f.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section">
        <h2>Where scans come from</h2>
        <div className="cards">
          <Panel>
            <h3>Referrers</h3>
            <ul>
              {data.referrers.map((r) => (
                <li key={r.source}>
                  {r.source}: {r.count}
                </li>
              ))}
            </ul>
          </Panel>
          <Panel>
            <h3>Countries</h3>
            <ul>
              {data.countries.map((c) => (
                <li key={c.country}>
                  {c.country}: {c.count}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </section>

      <section className="section">
        <h2>Signals to improve the tool</h2>
        <div className="cards">
          {data.signals.map((s) => (
            <Panel key={s.label}>
              <h3>{s.label}</h3>
              <p>{s.detail}</p>
            </Panel>
          ))}
        </div>
      </section>
    </main>
  );
}

/** The address against the host it was left under, in the list reader's words. */
const ORG_KIND: Record<OrgRequestView['kind'], string> = { match: "Host's domain", work: 'Work address', free: 'Free provider' };

function Count({ label, value, testId }: { label: string; value: number | string; testId?: string }) {
  return (
    <Panel className="count" corners>
      <div className="label">{label}</div>
      <div className="value" data-testid={testId}>
        {typeof value === 'number' ? value.toLocaleString('en-US') : value}
      </div>
    </Panel>
  );
}
