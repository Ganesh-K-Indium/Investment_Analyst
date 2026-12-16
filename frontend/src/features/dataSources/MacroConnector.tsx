import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { macroApi, type MacroOverview } from '../../services/macroApi';

/** The macro connector (FRED and BLS): what it feeds and when it last synced. The data itself is browsed under Documents > Market data. */
export const MacroConnector: React.FC = () => {
    const [data, setData] = useState<MacroOverview | null>(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => { macroApi.overview().then(setData).catch(() => setFailed(true)); }, []);

    const ok = !!data && data.series.length > 0;
    return (
        <section className="ds-section" aria-labelledby="ds-macro">
            <header className="ds-section__head">
                <h2 id="ds-macro">Macroeconomic data</h2>
                <p>FRED and BLS series (GDP, inflation, jobs, rates) the research and quant agents use. Refreshed automatically every day.</p>
            </header>
            {failed ? <p className="ds-empty">Could not load the macro connector.</p> : !data ? <p className="ds-empty">Loading…</p> : (
                <div className="data-sources-table"><table>
                    <thead><tr><th>Name</th><th>Details</th><th>Status</th><th><span className="ds-sr-only">Data</span></th></tr></thead>
                    <tbody><tr>
                        <td><div className="data-sources-table__name"><span className="data-sources-table__name-text">FRED + BLS</span><span className="data-sources-table__default-badge">Built in</span></div>
                            <div className="data-sources-table__provider">{data.source ?? 'Federal Reserve Economic Data, Bureau of Labor Statistics'}</div></td>
                        <td>{data.series.length} series{data.last_sync ? ` · last synced ${new Date(data.last_sync).toLocaleString()}` : ''}</td>
                        <td><span className={`data-sources-table__status data-sources-table__status--${ok ? 'active' : 'inactive'}`}>{ok ? '● Active' : '○ No data yet'}</span></td>
                        <td><Link to="/documents/data">View data</Link></td>
                    </tr></tbody>
                </table></div>
            )}
        </section>
    );
};
