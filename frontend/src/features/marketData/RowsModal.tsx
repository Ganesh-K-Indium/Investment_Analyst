import React, { useEffect, useState } from 'react';
import { Modal } from '../../components/ui/Modal';
import './MarketData.css';
import { Button } from '../../components/ui/Button';
import type { RowsPage } from '../../services/macroApi';

const PAGE = 50;
export type RowsLoader = (offset: number, limit: number) => Promise<RowsPage>;
export interface RowsTarget { id: string; title: string; load: RowsLoader }

const Body: React.FC<{ load: RowsLoader }> = ({ load }) => {
    const [offset, setOffset] = useState(0);
    const [page, setPage] = useState<RowsPage | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let live = true;
        load(offset, PAGE).then(p => { if (live) { setPage(p); setError(null); } })
            .catch(e => { if (live) setError(e instanceof Error ? e.message : 'Could not load rows'); });
        return () => { live = false; };
    }, [load, offset]);

    if (error) return <p className="ds-empty">{error}</p>;
    if (!page) return <p className="ds-empty">Loading…</p>;
    const total = page.total;
    const num = new Set(page.numeric ?? []);       // alignment follows the column, never the individual cell (a CUSIP of digits is still text)
    return (
        <>
            <div className="md-table md-table--rows">
                <table>
                    <thead><tr>{page.columns.map(c => <th key={c} className={num.has(c) ? 'md-num' : undefined}>{c}</th>)}</tr></thead>
                    <tbody>{page.rows.map((r, i) => <tr key={offset + i}>{r.map((v, j) => <td key={j} className={num.has(page.columns[j]) ? 'md-num' : undefined}>{v}</td>)}</tr>)}</tbody>
                </table>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12 }}>
                <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</Button>
                <span style={{ fontSize: 'var(--font-size-sm)', color: 'var(--color-text-secondary)' }}>
                    Rows {total === 0 ? 0 : offset + 1}–{Math.min(offset + PAGE, total)} of {total.toLocaleString()}
                </span>
                <Button variant="secondary" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>Next</Button>
            </div>
        </>
    );
};

/** Pages through the rows of one dataset. Each target gets a fresh viewer (key = id), so paging state never leaks between files. */
export const RowsModal: React.FC<{ target: RowsTarget | null; onClose: () => void }> = ({ target, onClose }) => (
    <Modal isOpen={target !== null} onClose={onClose} title={target?.title ?? ''} size="xxl">
        {target && <Body key={target.id} load={target.load} />}
    </Modal>
);
