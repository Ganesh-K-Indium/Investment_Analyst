import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageLayout } from '../../components/layout/PageLayout';
import { PageHeader } from '../../components/layout/PageHeader';
import { LibraryTabs } from '../library/LibraryTabs';
import { macroApi, type MacroOverview } from '../../services/macroApi';
import { form4DataApi, type Form4Ticker } from '../../services/form4DataApi';
import { nyseSamplesApi, type NyseOverview } from '../../services/nyseSamplesApi';
import { RowsModal, type RowsTarget } from './RowsModal';
import '../../pages/DataSources.css';      // section headings (.ds-section) and empty states
import './MarketData.css';

const money = (n: number) => `$${Math.round(n).toLocaleString()}`;
const fmtDate = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;

/** Documents > Market data: the datasets already ingested (macro CSVs, Form 4 insider trades, NYSE sample files). Click one to browse its rows. */
export const MarketDataPage: React.FC = () => {
    const [macro, setMacro] = useState<MacroOverview | null>(null);
    const [form4, setForm4] = useState<Form4Ticker[] | null>(null);
    const [nyse, setNyse] = useState<NyseOverview | null>(null);
    const [failed, setFailed] = useState<Record<string, boolean>>({});
    const [target, setTarget] = useState<RowsTarget | null>(null);

    useEffect(() => {
        const bad = (k: string) => () => setFailed(f => ({ ...f, [k]: true }));
        macroApi.overview().then(setMacro).catch(bad('macro'));
        form4DataApi.overview().then(r => setForm4(r.tickers)).catch(bad('form4'));
        nyseSamplesApi.overview().then(setNyse).catch(() => { /* showcase not enabled: the section is simply hidden */ });
    }, []);

    const status = (loaded: boolean, key: string, empty: boolean, emptyText: string) =>
        failed[key] ? <p className="ds-empty">Could not load this data.</p> : !loaded ? <p className="ds-empty">Loading…</p> : empty ? <p className="ds-empty">{emptyText}</p> : null;

    return (
        <PageLayout>
            <PageHeader title="Documents" description="Everything your research draws on, in one place." />
            <LibraryTabs />

            <section className="ds-section" aria-labelledby="md-macro">
                <header className="ds-section__head">
                    <h2 id="md-macro">Macroeconomic series</h2>
                    <p>FRED and BLS series stored as CSV files.{macro?.last_sync ? ` Last synced ${new Date(macro.last_sync).toLocaleString()}.` : ''} Click a series to view its rows.</p>
                </header>
                {status(macro !== null, 'macro', macro?.series.length === 0, 'No macro data has been downloaded yet.') ?? (
                    <div className="md-table"><table>
                        <thead><tr><th>Series</th><th>Source</th><th>Frequency</th><th className="md-num">Rows</th><th>Range</th><th className="md-num">Latest</th></tr></thead>
                        <tbody>{macro!.series.map(s => (
                            <tr key={s.key}>
                                <td><button type="button" className="md-link"
                                    onClick={() => setTarget({ id: `macro:${s.key}`, title: `${s.name} (${s.file})`, load: (o, l) => macroApi.rows(s.key, o, l) })}>{s.name}</button>
                                    <span className="md-sub">{s.file}{s.series_id ? ` · ${s.series_id}` : ''}</span></td>
                                <td>{s.source ?? '—'}</td><td>{s.frequency ?? '—'}</td><td className="md-num">{s.rows.toLocaleString()}</td>
                                <td>{s.first_date && s.last_date ? `${s.first_date} → ${s.last_date}` : '—'}</td>
                                <td className="md-num">{s.latest_value ?? '—'}{s.unit ? <span className="md-sub">{s.unit}</span> : null}</td>
                            </tr>))}</tbody>
                    </table></div>
                )}
            </section>

            <section className="ds-section" aria-labelledby="md-form4">
                <header className="ds-section__head">
                    <h2 id="md-form4">Insider trades (Form 4)</h2>
                    <p>SEC Form 4 transactions ingested into the database, by ticker. Click a ticker to view its transactions.</p>
                </header>
                {status(form4 !== null, 'form4', form4?.length === 0, 'No Form 4 data has been ingested yet.') ?? (
                    <div className="md-table"><table>
                        <thead><tr><th>Ticker</th><th className="md-num">Transactions</th><th className="md-num">Insiders</th><th>Latest</th><th className="md-num">Acquired</th><th className="md-num">Disposed</th></tr></thead>
                        <tbody>{form4!.map(t => (
                            <tr key={t.ticker}>
                                <td><button type="button" className="md-link"
                                    onClick={() => setTarget({ id: `f4:${t.ticker}`, title: `${t.ticker}${t.name ? ` · ${t.name}` : ''}: Form 4 transactions`, load: (o, l) => form4DataApi.rows(t.ticker, o, l) })}>{t.ticker}</button>
                                    {t.name && <span className="md-sub">{t.name}</span>}</td>
                                <td className="md-num">{t.transactions.toLocaleString()}</td><td className="md-num">{t.insiders}</td><td>{t.latest ?? '—'}</td><td className="md-num">{money(t.acquired_value)}</td><td className="md-num">{money(t.disposed_value)}</td>
                            </tr>))}</tbody>
                    </table></div>
                )}
            </section>

            {nyse && (
                <section className="ds-section" aria-labelledby="md-nyse">
                    <header className="ds-section__head">
                        <h2 id="md-nyse">NYSE sample files <span className="data-sources-table__default-badge">Demo</span></h2>
                        <p>Closing-price sample files downloaded from NYSE's public archive. Add more from <Link to="/data-sources">Data Sources</Link>.</p>
                    </header>
                    {nyse.saved.length === 0 ? <p className="ds-empty">No NYSE files saved yet.</p> : (
                        <div className="md-table"><table>
                            <thead><tr><th>File</th><th>Exchange</th><th>Trade date</th><th className="md-num">Symbols</th><th className="md-num">Size</th></tr></thead>
                            <tbody>{nyse.saved.map(s => (
                                <tr key={s.file}>
                                    <td><button type="button" className="md-link"
                                        onClick={() => setTarget({ id: `nyse:${s.file}`, title: s.file, load: (o, l) => nyseSamplesApi.rows(s.file, o, l) })}>{s.file}</button></td>
                                    <td>{s.exchange}</td><td>{fmtDate(s.date)}</td><td className="md-num">{s.rows.toLocaleString()}</td><td className="md-num">{s.size_kb} KB</td>
                                </tr>))}</tbody>
                        </table></div>
                    )}
                </section>
            )}

            <RowsModal target={target} onClose={() => setTarget(null)} />
        </PageLayout>
    );
};

export default MarketDataPage;
