import React, { useState, useEffect, useCallback, useRef } from 'react';
import { PageLayout } from '../components/layout/PageLayout';
import { PageHeader } from '../components/layout/PageHeader';
import { ReportPdfModal } from '../components/reports/ReportPdfModal';
import { EmailReportDialog } from '../components/reports/EmailReportDialog';
import { Button } from '../components/ui/Button';
import { StatTile } from '../components/ui/StatTile';
import { reportApi, type ReportResponse, type RepositoryStats } from '../services/reportApi';
import MyReports from './MyReports';
import './Repository.css';

export const Repository: React.FC = () => {
    const [activeView, setActiveView] = useState<'company' | 'my'>('company');

    // ── Stats ──────────────────────────────────────────────────────────────
    const [stats, setStats]           = useState<RepositoryStats | null>(null);
    const [statsLoading, setStatsLoading] = useState(true);

    // ── Search / filter ────────────────────────────────────────────────────
    const [searchQ, setSearchQ]               = useState('');
    const [filterCompany, setFilterCompany]   = useState('');
    const [filterFrom, setFilterFrom]         = useState('');
    const [filterTo, setFilterTo]             = useState('');

    // Typing settles for 300ms before a search request goes out
    const [debouncedQ, setDebouncedQ] = useState('');
    useEffect(() => {
        const t = window.setTimeout(() => setDebouncedQ(searchQ.trim()), 300);
        return () => window.clearTimeout(t);
    }, [searchQ]);

    // ── Viewer / email ─────────────────────────────────────────────────────
    const [viewReport, setViewReport] = useState<ReportResponse | null>(null);
    const [emailReport, setEmailReport] = useState<ReportResponse | null>(null);
    const [toast, setToast] = useState<string | null>(null);
    const toastTimer = useRef<number | undefined>(undefined);
    const showToast = (msg: string) => {
        setToast(msg);
        window.clearTimeout(toastTimer.current);
        toastTimer.current = window.setTimeout(() => setToast(null), 3200);
    };
    const requestSeq = useRef(0);

    // ── Results ────────────────────────────────────────────────────────────
    const [reports, setReports]     = useState<ReportResponse[]>([]);
    const [total, setTotal]         = useState(0);
    const [page, setPage]           = useState(1);
    const [loading, setLoading]     = useState(false);
    const PAGE_SIZE = 12;

    // ── Fetch stats ────────────────────────────────────────────────────────
    const fetchStats = () => {
        reportApi.getRepositoryStats()
            .then(setStats)
            .catch(console.error)
            .finally(() => setStatsLoading(false));
    };

    // Stats load on mount and again whenever the analyst comes back from My Reports
    useEffect(() => {
        if (activeView === 'company') fetchStats();
    }, [activeView]);

    // ── Fetch reports ──────────────────────────────────────────────────────
    const fetchReports = useCallback(async (p = 1) => {
        const seq = ++requestSeq.current;
        setLoading(true);
        try {
            const params = {
                company: filterCompany || undefined,
                from_date: filterFrom ? `${filterFrom}T00:00:00` : undefined,
                to_date:   filterTo   ? `${filterTo}T23:59:59`   : undefined,
                page: p, page_size: PAGE_SIZE,
            };
            const res = debouncedQ.length >= 2
                ? await reportApi.searchReports(debouncedQ, params)
                : await reportApi.listPublished(params);
            if (seq !== requestSeq.current) return; // a newer search already answered
            setReports(res.items);
            setTotal(res.total);
            setPage(p);
        } catch {
            if (seq === requestSeq.current) showToast('Couldn’t load reports — check your connection and try again');
        } finally {
            if (seq === requestSeq.current) setLoading(false);
        }
    }, [debouncedQ, filterCompany, filterFrom, filterTo]);

    useEffect(() => { fetchReports(1); }, [fetchReports]);

    // Refresh the current page when switching back from 'My Reports' (the initial load is the effect above)
    const firstView = useRef(true);
    useEffect(() => {
        if (firstView.current) { firstView.current = false; return; }
        if (activeView === 'company') fetchReports(page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeView]);

    const openRecent = async (id: number) => {
        try {
            setViewReport(await reportApi.getReport(id));
        } catch {
            showToast('Couldn’t open that report');
        }
    };

    const excerpt = (r: ReportResponse) => {
        const text = (r.content_markdown || '')
            .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
            .replace(/[#>*_`|-]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        return text.length > 180 ? `${text.slice(0, 180)}…` : text;
    };

    const totalPages = Math.ceil(total / PAGE_SIZE);

    // ── PDF download ───────────────────────────────────────────────────────
    const downloadPDF = async (id: number) => {
        try {
            await reportApi.downloadPdf(id);
        } catch {
            showToast('PDF download failed — try again');
        }
    };

    return (
        <>
        <PageLayout className="repo-page">
            <PageHeader
                title={activeView === 'company' ? 'Report Repository' : (
                    <>
                        <button type="button" className="repo-crumb" onClick={() => setActiveView('company')}>Repository</button>
                        <span className="repo-crumb-sep" aria-hidden="true">/</span>
                        My Reports
                    </>
                )}
                description={activeView === 'company'
                    ? 'Published analyst reports — browse, filter, and download.'
                    : 'Manage, review, and publish your generated reports.'}
                actions={activeView === 'company' ? <Button variant="outline" onClick={() => setActiveView('my')}>My Reports</Button> : undefined}
            />

                {activeView === 'my' ? (
                    <MyReports onReportChanged={() => { fetchStats(); fetchReports(page); }} />
                ) : (
                    <>
                        {/* Stats, then recent publications (only when there are some) */}
                        {!statsLoading && stats && (
                            <div className="repo-top">
                                <div className="repo-stats">
                                    <StatTile label="Published reports" value={stats.total_published} />
                                    <StatTile label="Published · last 2 days" value={stats.recent_reports.length >= 10 ? '10+' : stats.recent_reports.length} />
                                    {stats.top_companies.length > 0 && (
                                        <StatTile label="Most covered" value={<span className="repo-stats__name">{stats.top_companies[0].company}</span>} />
                                    )}
                                    {stats.top_analysts.length > 0 && (
                                        <StatTile label="Contributing analysts" value={stats.top_analysts.length >= 10 ? '10+' : stats.top_analysts.length} />
                                    )}
                                </div>

                                {stats.recent_reports.length > 0 && (
                                    <section className="repo-recent" aria-label="Recently published">
                                        <h2 className="repo-recent__title">Recently published</h2>
                                        <div className="repo-recent__items">
                                            {stats.recent_reports.map(r => (
                                                <button key={r.id} type="button" className="repo-recent__item" onClick={() => openRecent(r.id)} title="Preview">
                                                    <span className="repo-recent__name">{r.title || r.company_name}{r.ticker ? ` · ${r.ticker}` : ''}</span>
                                                    <span className="repo-recent__meta">
                                                        {r.author} · {new Date(r.published_at || r.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                                                    </span>
                                                </button>
                                            ))}
                                        </div>
                                    </section>
                                )}
                            </div>
                        )}

                {/* Search + Filters */}
                <div className="repo-filters">
                    <div className="repo-filters__search">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                        </svg>
                        <input
                            className="repo-filters__search-input"
                            placeholder="Search title, company, ticker or text — partial words work"
                            value={searchQ}
                            onChange={e => setSearchQ(e.target.value)}
                        />
                        {searchQ && (
                            <button className="repo-filters__clear" onClick={() => setSearchQ('')}>✕</button>
                        )}
                    </div>

                    <div className="repo-filters__row">
                        <input
                            className="repo-filters__input"
                            placeholder="Company / ticker"
                            value={filterCompany}
                            onChange={e => setFilterCompany(e.target.value)}
                        />

                        <label className="repo-filters__date-label">From</label>
                        <input type="date" className="repo-filters__date" value={filterFrom} onChange={e => setFilterFrom(e.target.value)} />
                        <label className="repo-filters__date-label">To</label>
                        <input type="date" className="repo-filters__date" value={filterTo} onChange={e => setFilterTo(e.target.value)} />

                        {stats && stats.top_companies.length > 1 && !filterCompany && (
                            <div className="repo-filters__chips" aria-label="Most-covered companies">
                                {stats.top_companies.slice(0, 5).map(c => (
                                    <button key={c.company} type="button" className="repo-filters__chip" onClick={() => setFilterCompany(c.company)}>
                                        {c.company} <span>{c.count}</span>
                                    </button>
                                ))}
                            </div>
                        )}

                        {(filterCompany || filterFrom || filterTo) && (
                            <button className="repo-filters__reset" onClick={() => { setFilterCompany(''); setFilterFrom(''); setFilterTo(''); }}>
                                Reset filters
                            </button>
                        )}
                    </div>
                </div>

                {/* Results */}
                <div className="repo-results">
                    <p className="repo-results__count">
                        {loading ? 'Loading…' : `${total} report${total !== 1 ? 's' : ''} found`}
                    </p>

                    {loading ? (
                        <div className="repo-results__loading">
                            <div className="repo-spinner" />
                        </div>
                    ) : reports.length === 0 ? (
                        <div className="repo-results__empty">
                            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                                <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/>
                                <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>
                            </svg>
                            <p>No reports found</p>
                            <span>Try adjusting your search or filters</span>
                        </div>
                    ) : (
                        <div className="repo-grid">
                            {reports.map(r => (
                                <div key={r.id} className="repo-card">
                                    <div className="repo-card__top">
                                        <div className="repo-card__meta">
                                            <span className="repo-card__company">{r.title || r.company_name}</span>
                                            {r.title && <span className="repo-card__ticker">{r.company_name}</span>}
                                            {r.ticker && <span className="repo-card__ticker">{r.ticker}</span>}
                                        </div>
                                    </div>

                                    {excerpt(r) && <p className="repo-card__excerpt">{excerpt(r)}</p>}

                                    <div className="repo-card__footer">
                                        <div className="repo-card__author-info">
                                            <div className="repo-card__avatar">{r.author_name.split(' ').map((w: string) => w[0]).join('').toUpperCase().slice(0, 2)}</div>
                                            <div>
                                                <span className="repo-card__author">{r.author_name}</span>
                                                {(() => {
                                                    const created = new Date(r.created_at);
                                                    const updated = new Date(r.updated_at);
                                                    const wasUpdated = updated.getTime() - created.getTime() > 60_000;
                                                    return wasUpdated ? (
                                                        <>
                                                            <span className="repo-card__date">
                                                                Updated {updated.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                                                            </span>
                                                            <span className="repo-card__date repo-card__date--secondary">
                                                                Created {created.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                                                            </span>
                                                        </>
                                                    ) : (
                                                        <span className="repo-card__date">
                                                            {created.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
                                                        </span>
                                                    );
                                                })()}
                                            </div>
                                        </div>
                                        <div className="repo-card__actions">
                                            <button className="repo-card__view-btn" onClick={() => setViewReport(r)} title="Preview report">
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                                                    <circle cx="12" cy="12" r="3"/>
                                                </svg>
                                            </button>
                                            <button className="repo-card__view-btn" onClick={() => setEmailReport(r)} title="Email this report" aria-label="Email this report">
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                    <rect x="2" y="4" width="20" height="16" rx="2" /><path d="M22 6l-10 7L2 6" />
                                                </svg>
                                            </button>
                                            <button className="repo-card__pdf-btn" onClick={() => downloadPDF(r.id)} title="Download PDF">
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                                                    <polyline points="7 10 12 15 17 10"/>
                                                    <line x1="12" y1="15" x2="12" y2="3"/>
                                                </svg>
                                                PDF
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Pagination */}
                    {totalPages > 1 && (
                        <div className="repo-pagination">
                            <button className="repo-pagination__btn" disabled={page === 1} onClick={() => fetchReports(page - 1)}>← Prev</button>
                            <span className="repo-pagination__info">Page {page} of {totalPages}</span>
                            <button className="repo-pagination__btn" disabled={page === totalPages} onClick={() => fetchReports(page + 1)}>Next →</button>
                        </div>
                    )}
                </div>
                </>
                )}
        </PageLayout>

            {/* ── Report Viewer Modal ─────────────────────────────────────── */}
            <ReportPdfModal
                report={viewReport}
                onClose={() => setViewReport(null)}
                actions={viewReport && (
                    <>
                        <button type="button" className="repo-modal__action" onClick={() => { const r = viewReport; setViewReport(null); setEmailReport(r); }}>Email</button>
                        <button type="button" className="repo-modal__action" onClick={() => downloadPDF(viewReport.id)}>Download</button>
                    </>
                )}
            />
            <EmailReportDialog
                isOpen={!!emailReport}
                onClose={() => setEmailReport(null)}
                reportId={emailReport?.id ?? null}
                reportTitle={emailReport ? (emailReport.title || emailReport.company_name) : ''}
                onSent={() => showToast('Email sent')}
            />
            {toast && <div className="repo-toast" role="status">{toast}</div>}
        </>
    );
};

export default Repository;
