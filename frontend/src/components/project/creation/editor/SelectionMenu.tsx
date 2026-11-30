import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import type { AssistAction } from '../../../../services/reportApi';
import { AI_ACTIONS } from './aiActions';
import { Icon } from './icons';
import { isolateSelectedText } from './isolateSelection';

// Module-level so their identity never changes: the React BubbleMenu re-registers its plugin (a transaction) whenever
// these props change, and our editor re-renders on every transaction — inline values here loop forever.
const MENU_OPTIONS = { placement: 'top', offset: 8 } as const;
type ShouldShowArgs = Parameters<NonNullable<React.ComponentProps<typeof BubbleMenu>['shouldShow']>>[0];
const shouldShowSelectionMenu = ({ editor, state }: ShouldShowArgs) =>
    // Images have their own toolbar; skip empty selections and non-editable mode.
    !state.selection.empty && editor.isEditable && !editor.isActive('image');

interface SelectionMenuProps {
    editor: Editor;
    onAssist: (action: AssistAction, instruction?: string) => void;
    onSaveAsClip: () => void;
    onLink: () => void;
    aiBusy: boolean;
}

function MenuBtn({ label, active, onClick, children, disabled }: {
    label: string; active?: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean;
}) {
    return (
        <button
            type="button"
            className={`sel-menu__btn${active ? ' sel-menu__btn--active' : ''}`}
            onMouseDown={e => e.preventDefault()} // keep the editor selection
            onClick={onClick}
            aria-label={label}
            title={label}
            disabled={disabled}
        >
            {children}
        </button>
    );
}

/** Floating toolbar over selected text: quick formatting, writing assist, save selection as a clip. */
export function SelectionMenu({ editor, onAssist, onSaveAsClip, onLink, aiBusy }: SelectionMenuProps) {
    const [aiOpen, setAiOpen] = useState(false);
    const [custom, setCustom] = useState('');
    const panelRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!aiOpen) return;
        const onDoc = (e: MouseEvent) => {
            if (panelRef.current && !panelRef.current.contains(e.target as Node)) setAiOpen(false);
        };
        document.addEventListener('mousedown', onDoc);
        return () => document.removeEventListener('mousedown', onDoc);
    }, [aiOpen]);

    const run = (action: AssistAction, instruction?: string) => {
        setAiOpen(false);
        setCustom('');
        onAssist(action, instruction);
    };

    return (
        <BubbleMenu
            editor={editor}
            options={MENU_OPTIONS}
            shouldShow={shouldShowSelectionMenu}
            className="sel-menu"
        >
            <div className="sel-menu__row">
                <div className="sel-menu__ai-wrap" ref={panelRef}>
                    <button
                        type="button"
                        className="sel-menu__ai-btn"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => setAiOpen(o => !o)}
                        disabled={aiBusy}
                        aria-expanded={aiOpen}
                    >
                        <Icon name="sparkle" size={14} />
                        {aiBusy ? 'Writing…' : 'Ask AI'}
                    </button>
                    {aiOpen && (
                        <div className="sel-menu__ai-panel" role="menu">
                            <form
                                className="sel-menu__ai-custom"
                                onSubmit={e => { e.preventDefault(); if (custom.trim()) run('custom', custom.trim()); }}
                            >
                                <input
                                    autoFocus
                                    value={custom}
                                    onChange={e => setCustom(e.target.value)}
                                    placeholder="e.g. add a risk caveat, make it punchier"
                                    aria-label="Tell the assistant what to change"
                                />
                                <button type="submit" disabled={!custom.trim()} aria-label="Run instruction">
                                    <Icon name="send" size={13} />
                                </button>
                            </form>
                            {AI_ACTIONS.map(a => (
                                <button key={a.action} type="button" role="menuitem" className="sel-menu__ai-item" onClick={() => run(a.action)}>
                                    <span>{a.label}</span>
                                    <span className="sel-menu__ai-hint">{a.hint}</span>
                                </button>
                            ))}
                        </div>
                    )}
                </div>
                <span className="sel-menu__divider" />
                <MenuBtn label="Bold (⌘B)" active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()}><strong>B</strong></MenuBtn>
                <MenuBtn label="Italic (⌘I)" active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()}><em>I</em></MenuBtn>
                <MenuBtn label="Underline (⌘U)" active={editor.isActive('underline')} onClick={() => editor.chain().focus().toggleUnderline().run()}><span style={{ textDecoration: 'underline' }}>U</span></MenuBtn>
                <MenuBtn label="Strikethrough" active={editor.isActive('strike')} onClick={() => editor.chain().focus().toggleStrike().run()}><span style={{ textDecoration: 'line-through' }}>S</span></MenuBtn>
                <MenuBtn label="Highlight" active={editor.isActive('highlight')} onClick={() => editor.chain().focus().toggleHighlight().run()}><Icon name="highlight" size={14} /></MenuBtn>
                <MenuBtn label="Link" active={editor.isActive('link')} onClick={onLink}><Icon name="link" size={14} /></MenuBtn>
                <span className="sel-menu__divider" />
                <MenuBtn label="Heading" active={editor.isActive('heading', { level: 2 })} onClick={() => { if (!editor.isActive('heading', { level: 2 })) isolateSelectedText(editor); editor.chain().focus().toggleHeading({ level: 2 }).run(); }}>H2</MenuBtn>
                <MenuBtn label="Quote" active={editor.isActive('blockquote')} onClick={() => { if (!editor.isActive('blockquote')) isolateSelectedText(editor); editor.chain().focus().toggleBlockquote().run(); }}><Icon name="quote" size={14} /></MenuBtn>
                <span className="sel-menu__divider" />
                <MenuBtn label="Save selection as a clip" onClick={onSaveAsClip}><Icon name="bookmark" size={14} /></MenuBtn>
            </div>
        </BubbleMenu>
    );
}
