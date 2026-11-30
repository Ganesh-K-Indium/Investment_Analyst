import { Icon } from './icons';

export interface AiSuggestion {
    label: string;
    status: 'loading' | 'ready' | 'error';
    html?: string;
    error?: string;
    /** `continue` inserts at the cursor; everything else replaces the selection it was asked about. */
    mode: 'replace' | 'insert';
}

interface AiResultCardProps {
    suggestion: AiSuggestion;
    onAccept: () => void;
    onInsertBelow: () => void;
    onRetry: () => void;
    onDiscard: () => void;
}

/** The assistant's proposal, shown before anything changes in the report. */
export function AiResultCard({ suggestion, onAccept, onInsertBelow, onRetry, onDiscard }: AiResultCardProps) {
    const { status, label, html, error, mode } = suggestion;
    return (
        <div className="ai-card" role="dialog" aria-label="Writing suggestion" aria-live="polite">
            <div className="ai-card__head">
                <Icon name="sparkle" size={14} />
                <span className="ai-card__label">{label}</span>
                <button type="button" className="ai-card__close" onClick={onDiscard} aria-label="Discard suggestion"><Icon name="x" size={14} /></button>
            </div>
            {status === 'loading' && (
                <div className="ai-card__loading">
                    <span className="ai-card__shimmer" />
                    <span className="ai-card__shimmer ai-card__shimmer--short" />
                    <span className="ai-card__shimmer" />
                </div>
            )}
            {status === 'error' && <p className="ai-card__error">{error}</p>}
            {status === 'ready' && html && (
                // Server-sanitized HTML from /reports/assist
                <div className="ai-card__body creation__editor-content--html" dangerouslySetInnerHTML={{ __html: html }} />
            )}
            <div className="ai-card__actions">
                {status === 'ready' && (
                    <>
                        <button type="button" className="ai-card__primary" onClick={onAccept}>
                            <Icon name="check" size={14} /> {mode === 'replace' ? 'Replace selection' : 'Insert'}
                        </button>
                        {mode === 'replace' && (
                            <button type="button" className="ai-card__secondary" onClick={onInsertBelow}>Insert below</button>
                        )}
                    </>
                )}
                {status !== 'loading' && <button type="button" className="ai-card__secondary" onClick={onRetry}>Try again</button>}
                <button type="button" className="ai-card__ghost" onClick={onDiscard}>{status === 'loading' ? 'Cancel' : 'Discard'}</button>
            </div>
        </div>
    );
}
