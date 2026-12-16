import type { ReactNode } from 'react';
import { Modal } from '../../ui';
import { Icon, type IconName } from './editor/icons';

export interface ReaderAction {
    label: string;
    icon?: IconName;
    onClick: () => void;
    variant?: 'primary' | 'default' | 'danger';
}

interface ReaderModalProps {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    badge?: { label: string; tone: string };
    meta?: ReactNode;
    /** Sanitized HTML to show in full */
    html?: string;
    imageUrl?: string | null;
    actions: ReaderAction[];
}

/** A clip, summary or draft at full size, with what you can do with it. */
export function ReaderModal({ isOpen, onClose, title, badge, meta, html, imageUrl, actions }: ReaderModalProps) {
    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            size={html?.includes('<table') ? 'xl' : 'lg'}      // wide enough for a clipped table
            title={
                <span className="reader__head">
                    <span className="reader__title">{title}</span>
                    {badge && <span className={`side-badge side-badge--${badge.tone}`}>{badge.label}</span>}
                </span>
            }
        >
            {meta && <div className="reader__meta">{meta}</div>}
            <div className="reader__body">
                {imageUrl && <img className="reader__image" src={imageUrl} alt={title} />}
                {html
                    ? <div className="reader__doc creation__editor-content--html" dangerouslySetInnerHTML={{ __html: html }} />
                    : !imageUrl && <p className="reader__empty">Nothing to show.</p>}
            </div>
            <div className="reader__actions">
                {actions.map(a => (
                    <button
                        key={a.label}
                        type="button"
                        className={`side-btn reader__btn${a.variant === 'primary' ? ' side-btn--primary' : a.variant === 'danger' ? ' reader__btn--danger' : ''}`}
                        onClick={() => { a.onClick(); onClose(); }}
                    >
                        {a.icon && <Icon name={a.icon} size={14} />}
                        {a.label}
                    </button>
                ))}
            </div>
        </Modal>
    );
}
