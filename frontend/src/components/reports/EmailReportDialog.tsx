import { useEffect, useState, type KeyboardEvent } from 'react';
import { reportApi, type EmailLogEntry, type EmailStatus } from '../../services/reportApi';
import { Modal } from '../ui';
import './EmailReportDialog.css';

const EMAIL_RE = /^[^@\s<>,;"']+@[^@\s<>,;"']+\.[^@\s<>,;"']+$/;

interface EmailReportDialogProps {
    isOpen: boolean;
    onClose: () => void;
    reportId: number | null;
    reportTitle: string;
    onSent?: (entry: EmailLogEntry) => void;
}

function RecipientInput({ id, label, values, onChange, error }: {
    id: string; label: string; values: string[]; onChange: (v: string[]) => void; error?: string | null;
}) {
    const [draft, setDraft] = useState('');

    const commit = (raw: string) => {
        const parts = raw.split(/[,;\s]+/).map(p => p.trim()).filter(Boolean);
        if (!parts.length) return;
        const next = [...values];
        for (const p of parts) if (!next.some(v => v.toLowerCase() === p.toLowerCase())) next.push(p);
        onChange(next);
        setDraft('');
    };

    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (['Enter', ',', ';', 'Tab'].includes(e.key) && draft.trim()) {
            e.preventDefault();
            commit(draft);
        } else if (e.key === 'Backspace' && !draft && values.length) {
            onChange(values.slice(0, -1));
        }
    };

    return (
        <div className="email-dlg__field">
            <label htmlFor={id}>{label}</label>
            <div className={`email-dlg__chips${error ? ' email-dlg__chips--error' : ''}`} onClick={() => document.getElementById(id)?.focus()}>
                {values.map(v => (
                    <span key={v} className={`email-dlg__chip${EMAIL_RE.test(v) ? '' : ' email-dlg__chip--bad'}`}>
                        {v}
                        <button type="button" onClick={() => onChange(values.filter(x => x !== v))} aria-label={`Remove ${v}`}>×</button>
                    </span>
                ))}
                <input
                    id={id}
                    value={draft}
                    onChange={e => setDraft(e.target.value)}
                    onKeyDown={onKeyDown}
                    onBlur={() => commit(draft)}
                    onPaste={e => { e.preventDefault(); commit(draft + e.clipboardData.getData('text')); }}
                    placeholder={values.length ? '' : 'name@firm.com'}
                    autoComplete="email"
                />
            </div>
            {error && <p className="email-dlg__error">{error}</p>}
        </div>
    );
}

/** Send a report by email: PDF attached, optional note and in-body copy. */
export function EmailReportDialog({ isOpen, onClose, reportId, reportTitle, onSent }: EmailReportDialogProps) {
    const [status, setStatus] = useState<EmailStatus | null>(null);
    const [to, setTo] = useState<string[]>([]);
    const [cc, setCc] = useState<string[]>([]);
    const [showCc, setShowCc] = useState(false);
    const [subject, setSubject] = useState('');
    const [message, setMessage] = useState('');
    const [attachPdf, setAttachPdf] = useState(true);
    const [includeBody, setIncludeBody] = useState(true);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [toError, setToError] = useState<string | null>(null);
    const [history, setHistory] = useState<EmailLogEntry[]>([]);
    const [sentTo, setSentTo] = useState<string[] | null>(null);

    useEffect(() => {
        if (!isOpen) return;
        setError(null);
        setToError(null);
        setSentTo(null);
        setSubject(`${reportTitle} — research report`);
        reportApi.emailStatus().then(setStatus).catch(() => setStatus({ enabled: false, max_recipients: 0, allowed_domains: [] }));
        if (reportId) reportApi.emailHistory(reportId).then(setHistory).catch(() => setHistory([]));
    }, [isOpen, reportId, reportTitle]);

    const validate = (): boolean => {
        const bad = [...to, ...cc].find(a => !EMAIL_RE.test(a));
        if (!to.length) { setToError('Add at least one recipient'); return false; }
        if (bad) { setToError(`"${bad}" isn't a valid email address`); return false; }
        if (status?.allowed_domains.length) {
            const outside = [...to, ...cc].find(a => !status.allowed_domains.includes(a.split('@')[1]?.toLowerCase()));
            if (outside) { setToError(`${outside} is outside the allowed domains (${status.allowed_domains.map(d => '@' + d).join(', ')})`); return false; }
        }
        if (status && to.length + cc.length > status.max_recipients) { setToError(`At most ${status.max_recipients} recipients`); return false; }
        setToError(null);
        return true;
    };

    const send = async () => {
        if (!reportId || !validate()) return;
        setSending(true);
        setError(null);
        try {
            const entry = await reportApi.emailReport(reportId, {
                to, cc, subject: subject.trim() || undefined, message: message.trim() || undefined,
                attach_pdf: attachPdf, include_body: includeBody,
            });
            setSentTo(entry.recipients);
            setHistory(h => [entry, ...h]);
            onSent?.(entry);
            setTo([]); setCc([]); setMessage('');
        } catch (e) {
            setError(e instanceof Error ? e.message : 'The email could not be sent. Try again.');
        } finally {
            setSending(false);
        }
    };

    const disabled = status !== null && !status.enabled;

    return (
        <Modal isOpen={isOpen} onClose={() => { if (!sending) onClose(); }} title="Email report" size="lg">
            <div className="email-dlg">
                {disabled ? (
                    <div className="email-dlg__notice" role="status">
                        <strong>Email isn’t set up on this server.</strong>
                        <span>An admin can turn it on by setting <code>smtp_host</code>, <code>smtp_username</code>, <code>smtp_password</code> and <code>smtp_from</code> in the server configuration. Until then, download the PDF and attach it yourself.</span>
                    </div>
                ) : sentTo ? (
                    <div className="email-dlg__success" role="status">
                        <strong>Sent.</strong> <span>{reportTitle} went to {sentTo.join(', ')}.</span>
                        <button type="button" className="email-dlg__link" onClick={() => setSentTo(null)}>Send to someone else</button>
                    </div>
                ) : (
                    <>
                        <RecipientInput id="email-to" label="To" values={to} onChange={v => { setTo(v); setToError(null); }} error={toError} />
                        {showCc ? (
                            <RecipientInput id="email-cc" label="Cc" values={cc} onChange={setCc} />
                        ) : (
                            <button type="button" className="email-dlg__link" onClick={() => setShowCc(true)}>Add Cc</button>
                        )}
                        <div className="email-dlg__field">
                            <label htmlFor="email-subject">Subject</label>
                            <input id="email-subject" value={subject} maxLength={250} onChange={e => setSubject(e.target.value)} />
                        </div>
                        <div className="email-dlg__field">
                            <label htmlFor="email-message">Note <span className="email-dlg__optional">optional</span></label>
                            <textarea id="email-message" rows={4} maxLength={5000} value={message} onChange={e => setMessage(e.target.value)}
                                placeholder="Shown above the report, e.g. the one thing you want them to take away." />
                        </div>
                        <div className="email-dlg__options">
                            <label><input type="checkbox" checked={attachPdf} onChange={e => setAttachPdf(e.target.checked)} /> Attach PDF</label>
                            <label><input type="checkbox" checked={includeBody} onChange={e => setIncludeBody(e.target.checked)} /> Include the report in the email body</label>
                        </div>
                        {status && status.allowed_domains.length > 0 && (
                            <p className="email-dlg__hint">Can be sent to {status.allowed_domains.map(d => '@' + d).join(', ')} addresses.</p>
                        )}
                        <p className="email-dlg__hint">Replies come back to you.</p>
                        {error && <p className="email-dlg__error email-dlg__error--block" role="alert">{error}</p>}
                    </>
                )}

                {history.length > 0 && (
                    <details className="email-dlg__history">
                        <summary>Sent {history.filter(h => h.status === 'sent').length} time{history.length === 1 ? '' : 's'} before</summary>
                        <ul>
                            {history.map(h => (
                                <li key={h.id}>
                                    <span className={`email-dlg__h-status email-dlg__h-status--${h.status}`}>{h.status === 'sent' ? 'Sent' : 'Failed'}</span>
                                    <span className="email-dlg__h-to">{h.recipients.join(', ')}</span>
                                    <span className="email-dlg__h-when">{new Date(h.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                                </li>
                            ))}
                        </ul>
                    </details>
                )}
            </div>
            <div className="email-dlg__footer">
                <button type="button" className="email-dlg__btn" onClick={onClose} disabled={sending}>{sentTo || disabled ? 'Close' : 'Cancel'}</button>
                {!disabled && !sentTo && (
                    <button type="button" className="email-dlg__btn email-dlg__btn--primary" onClick={send} disabled={sending || !reportId || status === null}>
                        {sending ? 'Sending…' : `Send${to.length + cc.length > 0 ? ` to ${to.length + cc.length}` : ''}`}
                    </button>
                )}
            </div>
        </Modal>
    );
}
