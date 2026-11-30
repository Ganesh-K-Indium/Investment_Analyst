import { useEffect, useState, type ReactNode } from 'react';
import { reportApi, type ReportResponse } from '../../services/reportApi';
import { Modal } from '../ui';

interface ReportPdfModalProps {
    report: ReportResponse | null;
    onClose: () => void;
    actions?: ReactNode;
}

/** Keyed by report id, so each report starts with fresh loading state. */
function PdfBody({ reportId, name }: { reportId: number; name: string }) {
    const [url, setUrl] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        let objectUrl: string | null = null;
        reportApi.fetchPdfBlobUrl(reportId, true)
            .then(u => {
                if (cancelled) { URL.revokeObjectURL(u); return; }
                objectUrl = u;
                setUrl(u);
            })
            .catch(err => { if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load PDF'); });
        return () => {
            cancelled = true;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [reportId]);

    if (error) return <div className="repo-modal__pdf-error">Couldn’t load the PDF: {error}</div>;
    if (!url) return <div className="repo-modal__pdf-loading">Loading PDF…</div>;
    return <iframe className="repo-modal__pdf-frame" src={url} title={`${name} report`} />;
}

/**
 * Shows a report's PDF in a modal. The PDF endpoint needs the auth header, which a plain <iframe src> can't send, so the
 * PDF is fetched as a blob and its object URL is revoked when the modal closes or switches report.
 * Styles: .repo-modal__* in pages/Repository.css (this modal is only used on the Repository page).
 */
export function ReportPdfModal({ report, onClose, actions }: ReportPdfModalProps) {
    if (!report) return null;
    const name = report.title || report.company_name;

    return (
        <Modal
            isOpen
            onClose={onClose}
            size="xl"
            fullHeight
            title={
                <div className="repo-modal__meta">
                    <span className="repo-modal__company">{name}</span>
                    {report.title && <span className="repo-modal__ticker">{report.company_name}</span>}
                    {report.ticker && <span className="repo-modal__ticker">{report.ticker}</span>}
                    <span className="repo-modal__author">by {report.author_name}</span>
                    <span className="repo-modal__date">
                        {new Date(report.updated_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>
                    {actions && <span className="repo-modal__actions">{actions}</span>}
                </div>
            }
        >
            <PdfBody key={report.id} reportId={report.id} name={name} />
        </Modal>
    );
}
