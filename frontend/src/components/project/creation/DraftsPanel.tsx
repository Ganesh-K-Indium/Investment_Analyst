import { useMemo, useState } from 'react';
import type { ReportResponse } from '../../../services/reportApi';
import { Icon } from './editor/icons';
import { countWords, sanitizeHtml } from './editor/html';
import { PanelEmpty, PanelSearch, PanelSkeleton } from './SidePanel';
import { ReaderModal } from './ReaderModal';

interface DraftsPanelProps {
    drafts: ReportResponse[];
    loading: boolean;
    editingId: number | null;
    onOpen: (r: ReportResponse) => void;
    onNew: () => void;
    onDuplicate: (r: ReportResponse) => void;
    onDelete: (r: ReportResponse) => void;
}

const when = (iso: string) => {
    const d = new Date(iso);
    const mins = Math.round((Date.now() - d.getTime()) / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    if (mins < 60 * 24) return `${Math.round(mins / 60)} h ago`;
    if (mins < 60 * 24 * 7) return `${Math.round(mins / 1440)} d ago`;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

/** Plain text of a draft for the card excerpt and word count. */
function plain(r: ReportResponse): string {
    return (r.content_markdown || '')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/[#>*_`|~-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/** This portfolio's unpublished reports, most recently edited first. */
export function DraftsPanel({ drafts, loading, editingId, onOpen, onNew, onDuplicate, onDelete }: DraftsPanelProps) {
    const [query, setQuery] = useState('');
    const [confirmId, setConfirmId] = useState<number | null>(null);
    const [reading, setReading] = useState<ReportResponse | null>(null);

    const rows = useMemo(() => drafts.map(r => {
        const text = plain(r);
        return { r, text, words: countWords(text) };
    }), [drafts]);

    const visible = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return rows;
        return rows.filter(({ r, text }) => [r.title, r.company_name, r.ticker, text].some(v => (v || '').toLowerCase().includes(q)));
    }, [rows, query]);

    return (
        <div className="side-panel">
            <PanelSearch value={query} onChange={setQuery} placeholder="Search drafts" action={{ label: 'Start a new report', icon: 'plus', onClick: onNew }} />

            {loading && drafts.length === 0 ? (
                <PanelSkeleton rows={3} />
            ) : visible.length === 0 ? (
                drafts.length === 0 ? (
                    <PanelEmpty icon="edit" title="No drafts yet"
                        action={<button type="button" className="side-btn" onClick={onNew}><Icon name="plus" size={13} /> New report</button>}>
                        Start writing — your report saves itself as a draft.
                    </PanelEmpty>
                ) : (
                    <PanelEmpty icon="search" title="No drafts match"
                        action={<button type="button" className="side-btn side-btn--ghost" onClick={() => setQuery('')}>Show all drafts</button>} />
                )
            ) : (
                <div className="side-list">
                    {visible.map(({ r, text, words }) => {
                        const active = editingId === r.id;
                        const name = r.title || r.company_name;
                        return (
                            <div key={r.id} className={`side-card draft-card${active ? ' draft-card--active' : ''}`}>
                                <div className="side-card__head">
                                    <button type="button" className="side-card__title draft-card__title" onClick={() => !active && onOpen(r)} title={active ? 'Open in the editor' : 'Open in the editor'}>
                                        {name}
                                    </button>
                                    <button type="button" className="side-icon-btn side-card__expand" onClick={() => setReading(r)} title="Preview" aria-label={`Preview ${name}`}>
                                        <Icon name="expand" size={13} />
                                    </button>
                                </div>
                                <div className="side-card__meta">
                                    {active
                                        ? <span className="side-badge side-badge--active">Editing now</span>
                                        : <span className="side-badge side-badge--draft">Draft</span>}
                                    <span className="draft-card__company">{r.title ? r.company_name : ''}{r.ticker ? `${r.title ? ' · ' : ''}${r.ticker}` : ''}</span>
                                </div>
                                {text
                                    ? <p className="draft-card__excerpt">{text}</p>
                                    : <p className="draft-card__excerpt draft-card__excerpt--empty">No content yet</p>}

                                {confirmId === r.id ? (
                                    <div className="draft-card__confirm" role="alertdialog" aria-label={`Delete ${name}`}>
                                        <span>Delete this draft? This can’t be undone.</span>
                                        <div>
                                            <button type="button" className="side-btn side-btn--ghost" onClick={() => setConfirmId(null)} autoFocus>Keep</button>
                                            <button type="button" className="side-btn side-btn--danger" onClick={() => { setConfirmId(null); onDelete(r); }}>Delete draft</button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="draft-card__footer">
                                        <span className="draft-card__stats">
                                            <Icon name="clock" size={12} /> {when(r.updated_at)}
                                            <span aria-hidden="true">·</span>
                                            {words.toLocaleString()} words
                                        </span>
                                        <span className="side-card__spacer" />
                                        <button type="button" className="side-icon-btn" onClick={() => onDuplicate(r)} title="Duplicate" aria-label={`Duplicate ${name}`}>
                                            <Icon name="duplicate" size={13} />
                                        </button>
                                        <button type="button" className="side-icon-btn side-icon-btn--danger" onClick={() => setConfirmId(r.id)} title="Delete" aria-label={`Delete ${name}`}>
                                            <Icon name="trash" size={13} />
                                        </button>
                                        {!active && (
                                            <button type="button" className="side-btn draft-card__open" onClick={() => onOpen(r)}>Open</button>
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            {reading && (
                <ReaderModal
                    isOpen
                    onClose={() => setReading(null)}
                    title={reading.title || reading.company_name}
                    badge={editingId === reading.id ? { label: 'Editing now', tone: 'active' } : { label: 'Draft', tone: 'draft' }}
                    meta={<>{reading.company_name}{reading.ticker ? ` · ${reading.ticker}` : ''} · edited {when(reading.updated_at)}</>}
                    html={sanitizeHtml(reading.content_html || '')}
                    actions={[
                        { label: 'Duplicate', icon: 'duplicate', onClick: () => onDuplicate(reading) },
                        ...(editingId === reading.id ? [] : [{ label: 'Open in editor', icon: 'edit' as const, variant: 'primary' as const, onClick: () => onOpen(reading) }]),
                    ]}
                />
            )}
        </div>
    );
}
