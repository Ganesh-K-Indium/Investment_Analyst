import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { reportApi, type ReportResponse } from '../services/reportApi';
import { useReportEditorStore } from '../store/reportEditorStore';
import { usePendingNavigationStore } from '../store/pendingNavigationStore';
import { EmailReportDialog } from '../components/reports/EmailReportDialog';
import { ReportPdfModal } from '../components/reports/ReportPdfModal';
import { Tooltip, TooltipTrigger, TooltipContent } from '../components/ui';
import './MyReports.css';

type FilterStatus = 'all' | 'draft' | 'published';
type SortKey = 'updated' | 'created';

const PAGE_SIZE = 25;

interface MyReportsProps {
    onReportChanged?: () => void;
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

function ActionBtn({ label, onClick, disabled, className = '', children }: {
    label: string; onClick: () => void; disabled?: boolean; className?: string; children: React.ReactNode;
}) {
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <button type="button" className={`myrep-action-btn myrep-action-btn--icon ${className}`} onClick={onClick} disabled={disabled} aria-label={label}>
                    {children}
                </button>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    );
}

const svg = (d: React.ReactNode) => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
const ICONS = {
    edit: svg(<><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z" /></>),
    eye: svg(<><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></>),
    mail: svg(<><rect x="2" y="4" width="20" height="16" rx="2" /><path d="M22 6l-10 7L2 6" /></>),
    download: svg(<><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></>),
    duplicate: svg(<><rect x="8" y="8" width="13" height="13" rx="2" /><path d="M4 16V5a1 1 0 011-1h11" /></>),
    trash: svg(<><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" /></>),
    search: svg(<><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></>),
};

export const MyReports: React.FC<MyReportsProps> = ({ onReportChanged }) => {
    const { userId } = useAuth();
    const navigate = useNavigate();
    const requestOpen = useReportEditorStore(s => s.requestOpen);
    const setPendingNav = usePendingNavigationStore(s => s.setPending);

    const [reports, setReports] = useState<ReportResponse[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [counts, setCounts] = useState<Record<FilterStatus, number>>({ all: 0, draft: 0, published: 0 });
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [filterStatus, setFilterStatus] = useState<FilterStatus>('all');
    const [sort, setSort] = useState<SortKey>('updated');
    const [query, setQuery] = useState('');
    const [debouncedQuery, setDebouncedQuery] = useState('');
    const [toast, setToast] = useState<string | null>(null);
    const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
    const [actionLoading, setActionLoading] = useState<number | null>(null);
    const [preview, setPreview] = useState<ReportResponse | null>(null);
    const [emailFor, setEmailFor] = useState<ReportResponse | null>(null);
    const toastTimer = useRef<number | undefined>(undefined);

    const showToast = (msg: string) => {
        setToast(msg);
        window.clearTimeout(toastTimer.current);
        toastTimer.current = window.setTimeout(() => setToast(null), 3000);
    };

    useEffect(() => {
        const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
        return () => window.clearTimeout(t);
    }, [query]);

    const fetchCounts = useCallback(async () => {
        if (!userId) return;
        try {
            const q = debouncedQuery || undefined;
            const [a, d, p] = await Promise.all([
                reportApi.getUserReports(userId, undefined, undefined, { q, pageSize: 1 }),
                reportApi.getUserReports(userId, 'draft', undefined, { q, pageSize: 1 }),
                reportApi.getUserReports(userId, 'published', undefined, { q, pageSize: 1 }),
            ]);
            setCounts({ all: a.total, draft: d.total, published: p.total });
        } catch {
            /* counts are a nicety; the list still loads */
        }
    }, [userId, debouncedQuery]);

    const fetchPage = useCallback(async (pageNo: number) => {
        if (!userId) return;
        if (pageNo === 1) setLoading(true); else setLoadingMore(true);
        try {
            const res = await reportApi.getUserReports(userId, filterStatus === 'all' ? undefined : filterStatus, undefined, {
                q: debouncedQuery || undefined, sort, page: pageNo, pageSize: PAGE_SIZE,
            });
            setReports(prev => (pageNo === 1 ? res.items : [...prev, ...res.items]));
            setTotal(res.total);
            setPage(pageNo);
        } catch {
            showToast('Couldn’t load your reports — refresh to try again');
        } finally {
            setLoading(false);
            setLoadingMore(false);
        }
    }, [userId, filterStatus, debouncedQuery, sort]);

    useEffect(() => { void fetchPage(1); }, [fetchPage]);
    useEffect(() => { void fetchCounts(); }, [fetchCounts]);

    const refresh = () => { void fetchPage(1); void fetchCounts(); onReportChanged?.(); };

    const handlePublish = async (r: ReportResponse) => {
        setActionLoading(r.id);
        try {
            if (r.status === 'draft') {
                await reportApi.publishReport(r.id, userId);
                showToast('Published to the repository');
            } else {
                await reportApi.unpublishReport(r.id, userId);
                showToast('Moved back to drafts');
            }
            refresh();
        } catch (err: unknown) {
            showToast(err instanceof Error ? err.message : 'That didn’t work — try again');
        } finally {
            setActionLoading(null);
        }
    };

    const handleDelete = async (id: number) => {
        setActionLoading(id);
        try {
            await reportApi.deleteReport(id, userId);
            showToast('Report deleted');
            setReports(prev => prev.filter(r => r.id !== id));
            setTotal(t => Math.max(0, t - 1));
            void fetchCounts();
            onReportChanged?.();
        } catch (err: unknown) {
            showToast(err instanceof Error ? err.message : 'Delete failed — try again');
        } finally {
            setActionLoading(null);
            setConfirmDelete(null);
        }
    };

    const handleDuplicate = async (r: ReportResponse) => {
        setActionLoading(r.id);
        try {
            await reportApi.duplicateReport(r.id);
            showToast('Copied to a new draft');
            refresh();
        } catch {
            showToast('Couldn’t duplicate — try again');
        } finally {
            setActionLoading(null);
        }
    };

    const downloadPDF = async (r: ReportResponse) => {
        try {
            await reportApi.downloadPdf(r.id, `${(r.title || r.company_name).replace(/[^\w.-]+/g, '_')}.pdf`);
        } catch (err: unknown) {
            showToast(err instanceof Error ? err.message : 'PDF download failed');
        }
    };

    const openInEditor = (r: ReportResponse) => {
        if (r.portfolio_id == null) return;
        requestOpen(r);
        setPendingNav({ portfolioId: String(r.portfolio_id), tab: 'Creation' });
        navigate('/home');
    };

    const hasMore = reports.length < total;

    return (
        <div className="myrep-content">
            <div className="myrep-toolbar">
                <div className="myrep-tabs" role="tablist" aria-label="Report status">
                    {(['all', 'draft', 'published'] as FilterStatus[]).map(s => (
                        <button
                            key={s}
                            role="tab"
                            aria-selected={filterStatus === s}
                            className={`myrep-tab ${filterStatus === s ? 'myrep-tab--active' : ''}`}
                            onClick={() => setFilterStatus(s)}
                        >
                            {s === 'all' ? 'All' : s === 'draft' ? 'Drafts' : 'Published'}
                            <span className="myrep-tab__count">{counts[s]}</span>
                        </button>
                    ))}
                </div>
                <div className="myrep-toolbar__right">
                    <div className="myrep-search">
                        {ICONS.search}
                        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search title, company, ticker" aria-label="Search your reports" />
                    </div>
                    <label className="myrep-sort">
                        <span>Sort</span>
                        <select value={sort} onChange={e => setSort(e.target.value as SortKey)}>
                            <option value="updated">Last edited</option>
                            <option value="created">Date created</option>
                        </select>
                    </label>
                </div>
            </div>

            {loading ? (
                <div className="myrep-loading"><div className="myrep-spinner" /></div>
            ) : reports.length === 0 ? (
                <div className="myrep-empty">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14,2 14,8 20,8" />
                    </svg>
                    {debouncedQuery ? (
                        <>
                            <p>No reports match “{debouncedQuery}”</p>
                            <button type="button" className="myrep-link" onClick={() => setQuery('')}>Clear search</button>
                        </>
                    ) : (
                        <>
                            <p>No {filterStatus !== 'all' ? (filterStatus === 'draft' ? 'drafts' : 'published reports') : 'reports'} yet</p>
                            <span>Open a portfolio and use the Creation tab to write your first report.</span>
                        </>
                    )}
                </div>
            ) : (
                <>
                    <div className="myrep-table-wrap">
                        <table className="myrep-table">
                            <thead>
                                <tr>
                                    <th>Report</th>
                                    <th>Status</th>
                                    <th>{sort === 'updated' ? 'Last edited' : 'Created'}</th>
                                    <th><span className="sr-only">Actions</span></th>
                                </tr>
                            </thead>
                            <tbody>
                                {reports.map(r => (
                                    <tr key={r.id} className={`myrep-row ${r.status === 'published' ? 'myrep-row--published' : ''}`}>
                                        <td className="myrep-cell myrep-cell--title">
                                            <button type="button" className="myrep-title-btn" onClick={() => setPreview(r)} title="Preview">
                                                <span className="myrep-company">{r.title || r.company_name}</span>
                                                <span className="myrep-subline">
                                                    {r.title && <span>{r.company_name}</span>}
                                                    {r.ticker && <span className="myrep-ticker">{r.ticker}</span>}
                                                </span>
                                            </button>
                                        </td>
                                        <td className="myrep-cell">
                                            <span className={`myrep-status myrep-status--${r.status}`}>
                                                {r.status === 'published' ? 'Published' : 'Draft'}
                                            </span>
                                        </td>
                                        <td className="myrep-cell myrep-cell--date">
                                            <span className="myrep-date-updated">{fmtDate(sort === 'updated' ? r.updated_at : r.created_at)}</span>
                                            <span className="myrep-date-created">
                                                {sort === 'updated' ? `Created ${fmtDate(r.created_at)}` : `Edited ${fmtDate(r.updated_at)}`}
                                            </span>
                                        </td>
                                        <td className="myrep-cell myrep-cell--actions">
                                            {confirmDelete === r.id ? (
                                                <div className="myrep-confirm">
                                                    <span>Delete “{r.title || r.company_name}”? This can’t be undone.</span>
                                                    <button className="myrep-confirm-yes" onClick={() => handleDelete(r.id)}>Delete report</button>
                                                    <button className="myrep-confirm-no" onClick={() => setConfirmDelete(null)}>Keep</button>
                                                </div>
                                            ) : (
                                                <div className="myrep-actions">
                                                    {r.portfolio_id != null && (
                                                        <ActionBtn label="Edit in Creation" onClick={() => openInEditor(r)}>{ICONS.edit}</ActionBtn>
                                                    )}
                                                    <ActionBtn label="Preview" onClick={() => setPreview(r)}>{ICONS.eye}</ActionBtn>
                                                    <ActionBtn label="Email" onClick={() => setEmailFor(r)}>{ICONS.mail}</ActionBtn>
                                                    <ActionBtn label="Download PDF" onClick={() => downloadPDF(r)}>{ICONS.download}</ActionBtn>
                                                    <ActionBtn label="Duplicate as new draft" onClick={() => handleDuplicate(r)} disabled={actionLoading === r.id}>{ICONS.duplicate}</ActionBtn>
                                                    <button
                                                        type="button"
                                                        className={`myrep-action-btn ${r.status === 'draft' ? 'myrep-action-btn--publish' : 'myrep-action-btn--unpublish'}`}
                                                        onClick={() => handlePublish(r)}
                                                        disabled={actionLoading === r.id}
                                                    >
                                                        {actionLoading === r.id ? '…' : r.status === 'draft' ? 'Publish' : 'Unpublish'}
                                                    </button>
                                                    <ActionBtn label="Delete" className="myrep-action-btn--delete" onClick={() => setConfirmDelete(r.id)}>{ICONS.trash}</ActionBtn>
                                                </div>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="myrep-footer">
                        <span>Showing {reports.length} of {total}</span>
                        {hasMore && (
                            <button type="button" className="myrep-more" onClick={() => fetchPage(page + 1)} disabled={loadingMore}>
                                {loadingMore ? 'Loading…' : 'Load more'}
                            </button>
                        )}
                    </div>
                </>
            )}

            <ReportPdfModal
                report={preview}
                onClose={() => setPreview(null)}
                actions={preview && (
                    <>
                        {preview.portfolio_id != null && (
                            <button type="button" className="myrep-action-btn" onClick={() => { const r = preview; setPreview(null); openInEditor(r); }}>Edit</button>
                        )}
                        <button type="button" className="myrep-action-btn" onClick={() => { const r = preview; setPreview(null); setEmailFor(r); }}>Email</button>
                    </>
                )}
            />

            <EmailReportDialog
                isOpen={!!emailFor}
                onClose={() => setEmailFor(null)}
                reportId={emailFor?.id ?? null}
                reportTitle={emailFor ? (emailFor.title || emailFor.company_name) : ''}
                onSent={() => showToast('Email sent')}
            />

            {toast && <div className="myrep-toast" role="status">{toast}</div>}
        </div>
    );
};

export default MyReports;
