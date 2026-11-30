import React, { useMemo, useRef, useState } from 'react';
import type { DraftItem } from '../../../services/reportApi';
import { clipToHtml } from './editor/html';
import { Icon } from './editor/icons';
import { FilterChips, PanelEmpty, PanelSearch, PanelSkeleton } from './SidePanel';
import { ReaderModal } from './ReaderModal';

export type ClipFilter = 'all' | 'secondary' | 'quant' | 'note';

const SOURCE_LABEL: Record<string, string> = { rag: 'Secondary', summary: 'Summary', quant: 'Quant', note: 'Note' };

export const CLIP_DRAG_TYPE = 'application/x-report-clip';

function matchesFilter(item: DraftItem, f: ClipFilter) {
    if (f === 'all') return true;
    if (f === 'secondary') return item.source === 'rag' || item.source === 'summary';
    if (f === 'quant') return item.source === 'quant';
    return item.source === 'note';
}

interface ClipPanelProps {
    items: DraftItem[];
    loading: boolean;
    onInsert: (items: DraftItem[], where: 'cursor' | 'end') => void;
    onRemove: (id: number) => void;
    onRename: (id: number, label: string) => Promise<void>;
    onReorder: (orderedIds: number[]) => void;
    onAddNote: (text: string) => Promise<void>;
    onClearAll: () => void;
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

type DragHandlers = Pick<React.HTMLAttributes<HTMLDivElement>, 'onDragStart' | 'onDragOver' | 'onDrop' | 'onDragEnd' | 'onDragLeave'>;

function ClipCard({
    item, selected, onToggleSelect, onInsert, onRemove, onRename, onExpand, dragHandlers, dropIndicator,
}: {
    item: DraftItem;
    selected: boolean;
    onToggleSelect: () => void;
    onInsert: (where: 'cursor' | 'end') => void;
    onRemove: () => void;
    onRename: (label: string) => Promise<void>;
    onExpand: () => void;
    dragHandlers: DragHandlers;
    dropIndicator: boolean;
}) {
    const [expanded, setExpanded] = useState(false);
    const [editing, setEditing] = useState(false);
    const [label, setLabel] = useState(item.label || '');
    const html = useMemo(() => clipToHtml({ ...item, image_url: null }), [item]);
    const source = item.source ?? 'rag';

    const commitRename = async () => {
        setEditing(false);
        const next = label.trim();
        if (next && next !== item.label) await onRename(next);
        else setLabel(item.label || '');
    };

    return (
        <div
            className={`side-card side-card--draggable side-card--${source}${selected ? ' side-card--selected' : ''}${dropIndicator ? ' side-card--drop-before' : ''}`}
            draggable={!editing}
            {...dragHandlers}
        >
            <div className="side-card__head">
                <input
                    type="checkbox"
                    className="side-card__check"
                    checked={selected}
                    onChange={onToggleSelect}
                    aria-label={`Select ${item.label || 'clip'}`}
                />
                {editing ? (
                    <input
                        className="side-card__title-input"
                        value={label}
                        autoFocus
                        aria-label="Clip name"
                        onChange={e => setLabel(e.target.value)}
                        onBlur={commitRename}
                        onKeyDown={e => {
                            if (e.key === 'Enter') { e.preventDefault(); void commitRename(); }
                            if (e.key === 'Escape') { setLabel(item.label || ''); setEditing(false); }
                        }}
                    />
                ) : (
                    <button type="button" className="side-card__title" onDoubleClick={() => setEditing(true)} onClick={() => setExpanded(x => !x)}
                        title="Click to expand · double-click to rename" aria-expanded={expanded}>
                        {item.label || item.item_type.toUpperCase()}
                    </button>
                )}
                <span className="side-card__grip" aria-hidden="true" title="Drag into the report, or up and down to reorder"><Icon name="grip" size={14} /></span>
                <button type="button" className="side-icon-btn side-card__expand" onClick={onExpand} title="Open full view" aria-label={`Open ${item.label || 'clip'} in full view`}>
                    <Icon name="expand" size={13} />
                </button>
            </div>
            <div className="side-card__meta">
                <span className={`side-badge side-badge--${source}`}>{SOURCE_LABEL[source] ?? 'Clip'}</span>
                {item.image_url && <span>Chart</span>}
                <span className="side-card__time">{shortDate(item.created_at)}</span>
            </div>
            {item.image_url && (
                <div className="side-card__image"><img src={item.image_url} alt={item.label || 'Chart'} draggable={false} /></div>
            )}
            {html && (
                <div
                    className={`side-card__preview${expanded ? ' side-card__preview--open' : ''}`}
                    dangerouslySetInnerHTML={{ __html: html }}
                />
            )}
            {html && (item.content || '').length > 140 && (
                <button type="button" className="side-card__more" onClick={() => setExpanded(x => !x)} aria-expanded={expanded}>
                    {expanded ? 'Show less' : 'Show more'} <span className={`side-card__chevron${expanded ? ' side-card__chevron--open' : ''}`}><Icon name="chevronDown" size={12} /></span>
                </button>
            )}
            <div className="side-card__actions">
                <button type="button" className="side-btn" onClick={() => onInsert('cursor')} title="Insert where your cursor is">
                    <Icon name="insert" size={13} /> Insert
                </button>
                <span className="side-card__spacer" />
                <button type="button" className="side-icon-btn" onClick={() => onInsert('end')} title="Add to the end of the report" aria-label="Add to end of report">
                    <Icon name="appendEnd" size={14} />
                </button>
                <button type="button" className="side-icon-btn" onClick={() => setEditing(true)} title="Rename" aria-label="Rename clip">
                    <Icon name="edit" size={13} />
                </button>
                <button type="button" className="side-icon-btn side-icon-btn--danger" onClick={onRemove} title="Remove from clips" aria-label="Remove clip">
                    <Icon name="trash" size={13} />
                </button>
            </div>
        </div>
    );
}

/** The analyst's collected research: search it, arrange it, and drag or insert it into the report. */
export function ClipPanel({ items, loading, onInsert, onRemove, onRename, onReorder, onAddNote, onClearAll }: ClipPanelProps) {
    const [filter, setFilter] = useState<ClipFilter>('all');
    const [query, setQuery] = useState('');
    const [selected, setSelected] = useState<Set<number>>(new Set());
    const [noteOpen, setNoteOpen] = useState(false);
    const [noteText, setNoteText] = useState('');
    const [savingNote, setSavingNote] = useState(false);
    const [dropTarget, setDropTarget] = useState<number | null>(null);
    const [reading, setReading] = useState<DraftItem | null>(null);
    const dragId = useRef<number | null>(null);

    const counts = useMemo(() => {
        const c: Record<ClipFilter, number> = { all: items.length, secondary: 0, quant: 0, note: 0 };
        for (const i of items) {
            if (matchesFilter(i, 'secondary')) c.secondary++;
            else if (matchesFilter(i, 'quant')) c.quant++;
            else if (matchesFilter(i, 'note')) c.note++;
        }
        return c;
    }, [items]);

    const visible = useMemo(() => {
        const q = query.trim().toLowerCase();
        return items.filter(i => matchesFilter(i, filter) && (!q
            || (i.label || '').toLowerCase().includes(q)
            || (i.content || '').toLowerCase().includes(q)));
    }, [items, filter, query]);

    const selectedItems = items.filter(i => selected.has(i.id));
    const toggle = (id: number) => setSelected(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });

    const saveNote = async () => {
        if (!noteText.trim()) return;
        setSavingNote(true);
        try {
            await onAddNote(noteText.trim());
            setNoteText('');
            setNoteOpen(false);
        } catch {
            /* the parent shows the error; keep the text so nothing is lost */
        } finally {
            setSavingNote(false);
        }
    };

    const dragHandlersFor = (item: DraftItem): DragHandlers => ({
        onDragStart: e => {
            dragId.current = item.id;
            // text/html lets the editor drop the clip exactly where it's released; the custom type marks a reorder within the list.
            e.dataTransfer.setData('text/html', clipToHtml(item));
            e.dataTransfer.setData('text/plain', item.content || item.label || '');
            e.dataTransfer.setData(CLIP_DRAG_TYPE, String(item.id));
            e.dataTransfer.effectAllowed = 'copyMove';
        },
        onDragOver: e => {
            if (!e.dataTransfer.types.includes(CLIP_DRAG_TYPE) || dragId.current === item.id) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setDropTarget(item.id);
        },
        onDragLeave: () => setDropTarget(t => (t === item.id ? null : t)),
        onDrop: e => {
            if (!e.dataTransfer.types.includes(CLIP_DRAG_TYPE)) return;
            e.preventDefault();
            const from = dragId.current;
            setDropTarget(null);
            if (from == null || from === item.id) return;
            const ids = items.map(i => i.id).filter(id => id !== from);
            ids.splice(ids.indexOf(item.id), 0, from);
            onReorder(ids);
        },
        onDragEnd: () => { dragId.current = null; setDropTarget(null); },
    });

    return (
        <div className="side-panel">
            <PanelSearch
                value={query}
                onChange={setQuery}
                placeholder="Search clips"
                action={{ label: noteOpen ? 'Close note' : 'Write a note', icon: 'plus', onClick: () => setNoteOpen(o => !o), active: noteOpen }}
            />
            <FilterChips
                label="Clip source"
                value={filter}
                onChange={setFilter}
                options={[
                    { key: 'all', label: 'All', count: counts.all },
                    { key: 'secondary', label: 'Secondary', count: counts.secondary },
                    { key: 'quant', label: 'Quant', count: counts.quant },
                    { key: 'note', label: 'Notes', count: counts.note },
                ]}
            />

            {noteOpen && (
                <div className="side-note">
                    <label htmlFor="clip-note" className="side-note__label">New note</label>
                    <textarea
                        id="clip-note"
                        value={noteText}
                        onChange={e => setNoteText(e.target.value)}
                        rows={4}
                        autoFocus
                        placeholder="An idea, a quote, a figure to check… Markdown works."
                        onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void saveNote(); }}
                    />
                    <div className="side-note__actions">
                        <span className="side-note__hint">⌘↵ to save</span>
                        <button type="button" className="side-btn side-btn--ghost" onClick={() => { setNoteOpen(false); setNoteText(''); }}>Cancel</button>
                        <button type="button" className="side-btn side-btn--primary" disabled={!noteText.trim() || savingNote} onClick={saveNote}>
                            {savingNote ? 'Saving…' : 'Save note'}
                        </button>
                    </div>
                </div>
            )}

            {selectedItems.length > 0 && (
                <div className="side-selection" role="status">
                    <span>{selectedItems.length} selected</span>
                    <button type="button" className="side-btn side-btn--ghost" onClick={() => setSelected(new Set())}>Clear</button>
                    <button type="button" className="side-btn side-btn--primary" onClick={() => { onInsert(selectedItems, 'cursor'); setSelected(new Set()); }}>
                        Insert {selectedItems.length}
                    </button>
                </div>
            )}

            {loading && items.length === 0 ? (
                <PanelSkeleton />
            ) : visible.length === 0 ? (
                items.length === 0 ? (
                    <PanelEmpty icon="bookmark" title="No clips yet">
                        Clip answers and charts in the research tabs, or select text in your report and save it as a clip.
                    </PanelEmpty>
                ) : (
                    <PanelEmpty icon="search" title="No clips match"
                        action={<button type="button" className="side-btn side-btn--ghost" onClick={() => { setQuery(''); setFilter('all'); }}>Show all clips</button>} />
                )
            ) : (
                <div className="side-list">
                    {visible.map(item => (
                        <ClipCard
                            key={item.id}
                            item={item}
                            selected={selected.has(item.id)}
                            onToggleSelect={() => toggle(item.id)}
                            onInsert={where => onInsert([item], where)}
                            onRemove={() => { onRemove(item.id); setSelected(prev => { const n = new Set(prev); n.delete(item.id); return n; }); }}
                            onRename={label => onRename(item.id, label)}
                            onExpand={() => setReading(item)}
                            dragHandlers={dragHandlersFor(item)}
                            dropIndicator={dropTarget === item.id}
                        />
                    ))}
                </div>
            )}

            {reading && (
                <ReaderModal
                    isOpen
                    onClose={() => setReading(null)}
                    title={reading.label || 'Clip'}
                    badge={{ label: SOURCE_LABEL[reading.source ?? 'rag'] ?? 'Clip', tone: reading.source ?? 'rag' }}
                    meta={<>Clipped {new Date(reading.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</>}
                    imageUrl={reading.image_url}
                    html={clipToHtml({ ...reading, image_url: null })}
                    actions={[
                        { label: 'Remove', icon: 'trash', variant: 'danger', onClick: () => onRemove(reading.id) },
                        { label: 'Copy text', icon: 'copy', onClick: () => { void navigator.clipboard.writeText(reading.content || '').catch(() => {}); } },
                        { label: 'Add to end', icon: 'appendEnd', onClick: () => onInsert([reading], 'end') },
                        { label: 'Insert at cursor', icon: 'insert', variant: 'primary', onClick: () => onInsert([reading], 'cursor') },
                    ]}
                />
            )}

            {items.length > 0 && (
                <div className="side-footer">
                    <span>Drag a clip into the report to place it exactly.</span>
                    <button type="button" className="side-link side-link--muted" onClick={onClearAll}>Clear all</button>
                </div>
            )}
        </div>
    );
}
