import type { ReactNode } from 'react';
import { Icon, type IconName } from './editor/icons';
import './SidePanel.css';

/** Shared building blocks for the Creation sidebar panels (Clips, Summaries, Drafts) so they look and behave alike. */

export function PanelSearch({ value, onChange, placeholder, action }: {
    value: string;
    onChange: (v: string) => void;
    placeholder: string;
    action?: { label: string; icon: IconName; onClick: () => void; active?: boolean };
}) {
    return (
        <div className="side-toolbar">
            <label className="side-search">
                <Icon name="search" size={14} />
                <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
                {value && (
                    <button type="button" onClick={() => onChange('')} aria-label="Clear search"><Icon name="x" size={12} /></button>
                )}
            </label>
            {action && (
                <button
                    type="button"
                    className={`side-icon-btn side-icon-btn--outlined${action.active ? ' side-icon-btn--active' : ''}`}
                    onClick={action.onClick}
                    title={action.label}
                    aria-label={action.label}
                    aria-pressed={action.active}
                >
                    <Icon name={action.icon} size={15} />
                </button>
            )}
        </div>
    );
}

export function FilterChips<K extends string>({ options, value, onChange, label }: {
    options: { key: K; label: string; count?: number }[];
    value: K;
    onChange: (k: K) => void;
    label: string;
}) {
    return (
        <div className="side-chips" role="tablist" aria-label={label}>
            {options.map(o => (
                <button
                    key={o.key}
                    type="button"
                    role="tab"
                    aria-selected={value === o.key}
                    className={`side-chip${value === o.key ? ' side-chip--active' : ''}`}
                    onClick={() => onChange(o.key)}
                >
                    {o.label}
                    {o.count !== undefined && o.count > 0 && <span className="side-chip__count">{o.count}</span>}
                </button>
            ))}
        </div>
    );
}

/** Placeholder rows while a panel loads (no spinner flash for fast loads: rows simply fill in). */
export function PanelSkeleton({ rows = 3 }: { rows?: number }) {
    return (
        <div className="side-list" aria-busy="true" aria-label="Loading">
            {Array.from({ length: rows }, (_, i) => (
                <div key={i} className="side-card side-card--skeleton">
                    <span className="side-skel side-skel--title" />
                    <span className="side-skel" />
                    <span className="side-skel side-skel--short" />
                </div>
            ))}
        </div>
    );
}

export function PanelEmpty({ icon, title, children, action }: { icon: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
    return (
        <div className="side-empty">
            <span className="side-empty__icon"><Icon name={icon} size={20} strokeWidth={1.75} /></span>
            <p className="side-empty__title">{title}</p>
            {children && <p className="side-empty__text">{children}</p>}
            {action}
        </div>
    );
}
