import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Link } from 'react-router-dom';
import { nyseSamplesApi, type NyseOverview } from '../../services/nyseSamplesApi';

const fmtDate = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;

/** Demo: NYSE sample closing-price files, downloaded and kept as CSV like the macro series. The quant agent reads them from here.
 *  Optional: shows nothing when the backend does not have the showcase (404), so it can be removed without touching the page's layout. */
export const NyseSamplesSection: React.FC<{ onShowToast: (m: string) => void; addSignal?: number; onAvailable?: (on: boolean) => void }> = ({ onShowToast, addSignal = 0, onAvailable }) => {
    const [data, setData] = useState<NyseOverview | null>(null);
    const [off, setOff] = useState(false);
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        try { setData(await nyseSamplesApi.overview()); }
        catch (e) { if (e instanceof Error && /not found|404/i.test(e.message)) setOff(true); }
    }, []);
    useEffect(() => { load(); }, [load]);
    useEffect(() => { onAvailable?.(!off); }, [off, onAvailable]);

    const run = useCallback(async (fn: () => Promise<string>) => {
        setBusy(true);
        try { onShowToast(await fn()); await load(); }
        catch (e) { onShowToast(`✗ ${e instanceof Error ? e.message : 'Download failed'}`); }
        finally { setBusy(false); }
    }, [load, onShowToast]);

    const downloadDemo = useCallback(() => run(async () => {
        const r = await nyseSamplesApi.demo();
        return `✓ Downloaded ${r.saved.length} file(s)${r.failed.length ? `, ${r.failed.length} failed` : ''}`;
    }), [run]);
    useEffect(() => { if (addSignal > 0) downloadDemo(); }, [addSignal]);   // eslint-disable-line react-hooks/exhaustive-deps -- only when the chooser asks

    if (off || !data) return null;
    const savedKeys = new Set(data.saved.map(s => `${s.exchange}${s.date}`));

    return (
        <section className="ds-section" aria-labelledby="ds-nyse">
            <header className="ds-section__head">
                <h2 id="ds-nyse">NYSE sample files <span className="data-sources-table__default-badge">Demo</span></h2>
                <p>Historical closing-price files from NYSE's public sample archive, saved here as CSV. View the rows under <Link to="/documents/data">Documents &gt; Market data</Link>, or ask the quant agent about them. {data.note}</p>
            </header>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                <Button variant="primary" disabled={busy} onClick={downloadDemo}>{busy ? 'Downloading…' : 'Download demo set'}</Button>
            </div>
            {data.saved.length === 0 ? <p className="ds-empty">No NYSE files saved yet. Download the demo set to try it.</p> : (
                <div className="data-sources-table">
                    <table>
                        <thead><tr><th>File</th><th>Exchange</th><th>Trade date</th><th>Symbols</th><th>Size</th><th><span className="ds-sr-only">Actions</span></th></tr></thead>
                        <tbody>
                            {data.saved.map(s => (
                                <tr key={s.file}>
                                    <td>{s.file}</td><td>{s.exchange}</td><td>{fmtDate(s.date)}</td><td>{s.rows.toLocaleString()}</td><td>{s.size_kb} KB</td>
                                    <td><button className="data-sources-table__action-btn data-sources-table__action-btn--danger" aria-label={`Delete ${s.file}`} title="Delete"
                                        onClick={() => run(async () => { await nyseSamplesApi.remove(s.file); return '✓ File deleted'; })}>✕</button></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            {data.available.some(a => !savedKeys.has(`${a.exchange}${a.date}`)) && (
                <p className="ds-section__head" style={{ marginTop: 12 }}>
                    <span style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-text-secondary)' }}>More available: </span>
                    {data.available.filter(a => !savedKeys.has(`${a.exchange}${a.date}`)).map(a => (
                        <button key={a.exchange + a.date} disabled={busy} style={{ marginRight: 8, fontSize: 'var(--font-size-sm)', background: 'none', border: 0, color: 'var(--color-primary, #2563eb)', cursor: 'pointer', textDecoration: 'underline' }}
                            onClick={() => run(async () => { await nyseSamplesApi.download(a.exchange, a.date); return `✓ Saved ${a.exchange} ${fmtDate(a.date)}`; })}>
                            {a.exchange} {fmtDate(a.date)}
                        </button>
                    ))}
                </p>
            )}
        </section>
    );
};
