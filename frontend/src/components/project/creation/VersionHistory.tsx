import { useEffect, useState } from 'react';
import { reportApi, type ReportResponse, type ReportVersion } from '../../../services/reportApi';
import { Modal } from '../../ui';
import { sanitizeHtml } from './editor/html';

interface VersionHistoryProps {
    reportId: number;
    isOpen: boolean;
    onClose: () => void;
    onRestored: (report: ReportResponse) => void;
}

const fmt = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Every explicit save of this report; preview one and make it current. */
export function VersionHistory({ reportId, isOpen, onClose, onRestored }: VersionHistoryProps) {
    const [versions, setVersions] = useState<ReportVersion[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [active, setActive] = useState<ReportVersion | null>(null);
    const [restoring, setRestoring] = useState(false);
    const [previewLoading, setPreviewLoading] = useState(false);

    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        setLoading(true);
        setError(null);
        setActive(null);
        reportApi.listVersions(reportId)
            .then(v => { if (!cancelled) setVersions(v); })
            .catch(() => { if (!cancelled) setError('Couldn’t load version history. Close this and try again.'); })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [isOpen, reportId]);

    const open = async (v: ReportVersion) => {
        setActive(v);
        setPreviewLoading(true);
        try {
            setActive(await reportApi.getVersion(reportId, v.id));
        } catch {
            setError('Couldn’t load that version.');
        } finally {
            setPreviewLoading(false);
        }
    };

    const restore = async () => {
        if (!active) return;
        setRestoring(true);
        try {
            onRestored(await reportApi.restoreVersion(reportId, active.id));
            onClose();
        } catch {
            setError('Restore failed — your current version is unchanged.');
        } finally {
            setRestoring(false);
        }
    };

    return (
        <Modal isOpen={isOpen} onClose={onClose} title="Version history" size="xl">
            <div className="versions">
                <aside className="versions__list" aria-label="Saved versions">
                    {loading && <div className="creation__empty-state"><div className="spinner" /></div>}
                    {!loading && versions.length === 0 && !error && (
                        <p className="versions__empty">No saved versions yet. Each time you press Save version, a copy is kept here.</p>
                    )}
                    {versions.map((v, i) => (
                        <button
                            key={v.id}
                            type="button"
                            className={`versions__item${active?.id === v.id ? ' versions__item--active' : ''}`}
                            onClick={() => open(v)}
                        >
                            <span className="versions__when">{fmt(v.created_at)}{i === 0 && <span className="versions__tag">Latest</span>}</span>
                            <span className="versions__meta">{v.title || 'Untitled'} · {v.word_count.toLocaleString()} words</span>
                        </button>
                    ))}
                </aside>
                <section className="versions__preview">
                    {error && <p className="versions__error" role="alert">{error}</p>}
                    {!active ? (
                        <p className="versions__empty">Pick a version to preview it.</p>
                    ) : previewLoading ? (
                        <div className="creation__empty-state"><div className="spinner" /></div>
                    ) : (
                        <>
                            <div className="versions__preview-head">
                                <strong>{active.title || 'Untitled'}</strong>
                                <span>{fmt(active.created_at)}</span>
                            </div>
                            <div className="versions__doc creation__editor-content--html" dangerouslySetInnerHTML={{ __html: sanitizeHtml(active.content_html || '') }} />
                        </>
                    )}
                </section>
            </div>
            <div className="creation__dialog-footer">
                <button type="button" className="creation__dialog-cancel" onClick={onClose}>Close</button>
                <button type="button" className="creation__dialog-proceed" disabled={!active || previewLoading || restoring} onClick={restore}>
                    {restoring ? 'Restoring…' : 'Restore this version'}
                </button>
            </div>
        </Modal>
    );
}
