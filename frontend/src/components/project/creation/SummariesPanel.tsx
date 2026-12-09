import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import ReactMarkdown from 'react-markdown';
import { marked } from 'marked';
import { chatApi, type SummaryItem, type ChatSessionResponse } from '../../../services/chatApi';
import { Modal } from '../../ui';
import { FilterChips, PanelEmpty, PanelSearch, PanelSkeleton } from './SidePanel';
import { markdownToHtml, processMarkdownContent } from './editor/html';
import { ReaderModal } from './ReaderModal';
import { Icon } from './editor/icons';

interface SummariesPanelProps {
    userId: string;
    projectId: string;
    onInsert: (markdown: string) => void;
    showToast: (msg: string) => void;
    onCountChange?: (n: number) => void;
}

type Tab = 'all' | 'secondary' | 'quant';

async function copyRich(text: string) {
    try {
        const html = marked.parse(text) as string;
        await navigator.clipboard.write([new ClipboardItem({
            'text/plain': new Blob([text], { type: 'text/plain' }),
            'text/html': new Blob([html], { type: 'text/html' }),
        })]);
    } catch {
        await navigator.clipboard.writeText(text).catch(() => {});
    }
}

/** Session summaries (and consolidated ones) the analyst can drop into the report. */
export function SummariesPanel({ userId, projectId, onInsert, showToast, onCountChange }: SummariesPanelProps) {
    const [tab, setTab] = useState<Tab>('all');
    const [query, setQuery] = useState('');
    const [reading, setReading] = useState<(SummaryItem & { kind: 'secondary' | 'quant' }) | null>(null);
    const [summaries, setSummaries] = useState<{ rag: SummaryItem[]; quant: SummaryItem[] }>({ rag: [], quant: [] });
    const [loading, setLoading] = useState(false);
    const [expanded, setExpanded] = useState<string | null>(null);

    const [dialogOpen, setDialogOpen] = useState(false);
    const [grouped, setGrouped] = useState<{ rag: ChatSessionResponse[]; compare: ChatSessionResponse[]; quant: ChatSessionResponse[] }>({ rag: [], compare: [], quant: [] });
    const [picked, setPicked] = useState<Set<string>>(new Set());
    const [openSections, setOpenSections] = useState<Set<string>>(new Set(['rag', 'compare', 'quant']));
    const [loadingChats, setLoadingChats] = useState(false);
    const [generating, setGenerating] = useState(false);

    const fetchSummaries = useCallback(async () => {
        if (!userId) return;
        setLoading(true);
        try {
            const data = await chatApi.getUserSummaries(userId, parseInt(projectId));
            setSummaries(data);
            onCountChange?.(data.rag.length + data.quant.length);
        } catch (err) {
            console.error('Failed to fetch summaries:', err);
        } finally {
            setLoading(false);
        }
    }, [userId, projectId, onCountChange]);

    useEffect(() => { void fetchSummaries(); }, [fetchSummaries]);

    const deleteSummary = async (sessionId: string) => {
        try {
            await chatApi.deleteSessionSummary(sessionId);
            setSummaries(prev => {
                const next = { rag: prev.rag.filter(s => s.session_id !== sessionId), quant: prev.quant.filter(s => s.session_id !== sessionId) };
                onCountChange?.(next.rag.length + next.quant.length);
                return next;
            });
        } catch {
            showToast('Couldn’t delete that summary — try again');
        }
    };

    const clearAll = async () => {
        if (!window.confirm('Delete all summaries? This can’t be undone.')) return;
        try {
            await chatApi.clearAllUserSummaries(userId, parseInt(projectId));
            setSummaries({ rag: [], quant: [] });
            onCountChange?.(0);
        } catch {
            showToast('Couldn’t clear summaries — try again');
        }
    };

    const openDialog = async () => {
        setDialogOpen(true);
        setLoadingChats(true);
        setPicked(new Set());
        try {
            const sessions = await chatApi.getUserSessions(userId, undefined, parseInt(projectId));
            const g = { rag: [] as ChatSessionResponse[], compare: [] as ChatSessionResponse[], quant: [] as ChatSessionResponse[] };
            for (const s of sessions) {
                if (s.agent_type === 'quant') g.quant.push(s);
                else if (s.session_metadata?.type === 'compare') g.compare.push(s);
                else g.rag.push(s);
            }
            setGrouped(g);
        } catch {
            showToast('Couldn’t load your chats — try again');
        } finally {
            setLoadingChats(false);
        }
    };

    const generate = async () => {
        if (picked.size === 0) return;
        setGenerating(true);
        try {
            await chatApi.generateConsolidatedSummary(Array.from(picked));
            showToast('Summary generated');
            setDialogOpen(false);
            void fetchSummaries();
        } catch {
            showToast('Summary generation failed — try again');
        } finally {
            setGenerating(false);
        }
    };

    const toggleSet = (setter: Dispatch<SetStateAction<Set<string>>>, key: string) =>
        setter(prev => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n; });

    const all = useMemo(() => [
        ...summaries.rag.map(x => ({ ...x, kind: 'secondary' as const })),
        ...summaries.quant.map(x => ({ ...x, kind: 'quant' as const })),
    ], [summaries]);
    const current = useMemo(() => {
        const q = query.trim().toLowerCase();
        return all.filter(s => (tab === 'all' || s.kind === tab)
            && (!q || (s.title || '').toLowerCase().includes(q) || s.summary.toLowerCase().includes(q)));
    }, [all, tab, query]);

    return (
        <div className="side-panel">
            <PanelSearch
                value={query}
                onChange={setQuery}
                placeholder="Search summaries"
                action={{ label: 'Generate a summary from several chats', icon: 'sparkle', onClick: openDialog }}
            />
            <FilterChips
                label="Summary source"
                value={tab}
                onChange={setTab}
                options={[
                    { key: 'all', label: 'All', count: all.length },
                    { key: 'secondary', label: 'Secondary', count: summaries.rag.length },
                    { key: 'quant', label: 'Quant', count: summaries.quant.length },
                ]}
            />
            {loading && all.length === 0 ? (
                <PanelSkeleton />
            ) : current.length === 0 ? (
                all.length === 0 ? (
                    <PanelEmpty icon="file" title="No summaries yet"
                        action={<button type="button" className="side-btn" onClick={openDialog}><Icon name="sparkle" size={13} /> Generate summary</button>}>
                        Use Summarize in a research chat, or combine several chats into one summary.
                    </PanelEmpty>
                ) : (
                    <PanelEmpty icon="search" title="No summaries match"
                        action={<button type="button" className="side-btn side-btn--ghost" onClick={() => { setQuery(''); setTab('all'); }}>Show all summaries</button>} />
                )
            ) : (
                <div className="side-list">
                    {current.map(item => {
                        const open = expanded === item.session_id;
                        return (
                            <div key={item.session_id} className={`side-card side-card--${item.kind === 'quant' ? 'quant' : 'summary'}${open ? ' side-card--open' : ''}`}>
                                <div className="side-card__head">
                                    <button type="button" className="side-card__title" onClick={() => setExpanded(open ? null : item.session_id)} aria-expanded={open} title={open ? 'Collapse' : 'Expand'}>
                                        {item.title || 'Untitled session'}
                                    </button>
                                    <button type="button" className="side-icon-btn side-card__expand" onClick={() => setReading(item)} title="Open full view" aria-label={`Open ${item.title || 'summary'} in full view`}>
                                        <Icon name="expand" size={13} />
                                    </button>
                                </div>
                                <div className="side-card__meta">
                                    <span className={`side-badge side-badge--${item.kind === 'quant' ? 'quant' : 'summary'}`}>{item.kind === 'quant' ? 'Quant' : 'Secondary'}</span>
                                    <span>{item.message_count} msgs</span>
                                    {item.summary_updated_at && <span className="side-card__time">{new Date(item.summary_updated_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>}
                                </div>
                                <div className={`side-card__preview side-card__preview--md${open ? ' side-card__preview--open' : ''}`}>
                                    <ReactMarkdown
                                        components={{
                                            img: ({ node: _node, ...props }) => <img {...props} className="report-image" />,
                                        }}
                                    >
                                        {processMarkdownContent(item.summary)}
                                    </ReactMarkdown>
                                </div>
                                <button type="button" className="side-card__more" onClick={() => setExpanded(open ? null : item.session_id)} aria-expanded={open}>
                                    {open ? 'Show less' : 'Show more'} <span className={`side-card__chevron${open ? ' side-card__chevron--open' : ''}`}><Icon name="chevronDown" size={12} /></span>
                                </button>
                                <div className="side-card__actions">
                                    <button type="button" className="side-btn" onClick={() => onInsert(item.summary)} title="Insert where your cursor is">
                                        <Icon name="insert" size={13} /> Insert
                                    </button>
                                    <span className="side-card__spacer" />
                                    <button type="button" className="side-icon-btn" onClick={() => { void copyRich(item.summary).then(() => showToast('Summary copied')); }} title="Copy" aria-label="Copy summary">
                                        <Icon name="copy" size={13} />
                                    </button>
                                    <button type="button" className="side-icon-btn side-icon-btn--danger" onClick={() => deleteSummary(item.session_id)} title="Delete summary" aria-label="Delete summary">
                                        <Icon name="trash" size={13} />
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
            {reading && (
                <ReaderModal
                    isOpen
                    onClose={() => setReading(null)}
                    title={reading.title || 'Untitled session'}
                    badge={{ label: reading.kind === 'quant' ? 'Quant' : 'Secondary', tone: reading.kind === 'quant' ? 'quant' : 'summary' }}
                    meta={<>{reading.message_count} messages{reading.summary_updated_at && <> · updated {new Date(reading.summary_updated_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</>}</>}
                    html={markdownToHtml(reading.summary)}
                    actions={[
                        { label: 'Delete', icon: 'trash', variant: 'danger', onClick: () => { void deleteSummary(reading.session_id); } },
                        { label: 'Copy', icon: 'copy', onClick: () => { void copyRich(reading.summary).then(() => showToast('Summary copied')); } },
                        { label: 'Insert at cursor', icon: 'insert', variant: 'primary', onClick: () => onInsert(reading.summary) },
                    ]}
                />
            )}

            {all.length > 0 && (
                <div className="side-footer">
                    <span>{all.length} summar{all.length === 1 ? 'y' : 'ies'}</span>
                    <button type="button" className="side-link side-link--muted" onClick={clearAll}>Delete all</button>
                </div>
            )}

            <Modal isOpen={dialogOpen} onClose={() => { if (!generating) setDialogOpen(false); }} title="Generate a consolidated summary" size="md">
                <div className="creation__dialog-body">
                    {loadingChats ? (
                        <div className="creation__dialog-loading"><div className="spinner" /><p>Loading chats…</p></div>
                    ) : (
                        <div className="creation__dialog-sections">
                            {([['rag', 'Document research'], ['compare', 'Stock comparison'], ['quant', 'Quant']] as const).map(([key, label]) => {
                                const sessions = grouped[key];
                                const isOpen = openSections.has(key);
                                const n = sessions.filter(s => picked.has(s.session_id)).length;
                                return (
                                    <div key={key} className="creation__dialog-section">
                                        <button type="button" className={`creation__dialog-section-header ${isOpen ? 'creation__dialog-section-header--open' : ''}`}
                                            onClick={() => toggleSet(setOpenSections, key)} aria-expanded={isOpen}>
                                            <span className="creation__dialog-section-label">{label}</span>
                                            <span className="creation__dialog-section-count">{sessions.length} chats</span>
                                            {n > 0 && <span className="creation__dialog-section-selected">{n} selected</span>}
                                            <span className={`creation__dialog-section-chevron ${isOpen ? 'creation__dialog-section-chevron--open' : ''}`}><Icon name="chevronDown" size={14} /></span>
                                        </button>
                                        {isOpen && (
                                            <div className="creation__dialog-section-body">
                                                {sessions.length === 0 ? (
                                                    <p className="creation__dialog-no-chats">No chats here yet</p>
                                                ) : sessions.map(s => (
                                                    <label key={s.session_id} className="creation__dialog-chat-item">
                                                        <input type="checkbox" className="creation__dialog-checkbox" checked={picked.has(s.session_id)}
                                                            onChange={() => toggleSet(setPicked, s.session_id)} />
                                                        <div className="creation__dialog-chat-info">
                                                            <span className="creation__dialog-chat-title">{s.title || 'Untitled'}</span>
                                                            <span className="creation__dialog-chat-meta">
                                                                {s.message_count} msgs · {new Date(s.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                                                            </span>
                                                        </div>
                                                    </label>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
                <div className="creation__dialog-footer">
                    <button type="button" className="creation__dialog-cancel" onClick={() => setDialogOpen(false)} disabled={generating}>Cancel</button>
                    <button type="button" className="creation__dialog-proceed" onClick={generate} disabled={picked.size === 0 || generating}>
                        {generating ? <><div className="spinner spinner--small" /> Generating…</> : `Generate from ${picked.size || ''} chat${picked.size === 1 ? '' : 's'}`}
                    </button>
                </div>
            </Modal>
        </div>
    );
}
