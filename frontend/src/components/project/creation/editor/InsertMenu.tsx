import type { ComponentProps } from 'react';
import type { Editor } from '@tiptap/react';
import { FloatingMenu } from '@tiptap/react/menus';
import { Icon, type IconName } from './icons';

// Stable identities on purpose — see SelectionMenu: changing these props makes FloatingMenu re-register its plugin.
const MENU_OPTIONS = { placement: 'left-start', offset: 8 } as const;
type ShouldShowArgs = Parameters<NonNullable<ComponentProps<typeof FloatingMenu>['shouldShow']>>[0];
const shouldShowInsertMenu = ({ editor, state }: ShouldShowArgs) => {
    const { $from, empty } = state.selection;
    if (!empty || !editor.isEditable || !editor.isFocused) return false;
    // Only on an empty top-level paragraph (not inside lists, quotes or tables)
    return $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0 && $from.depth === 1;
};

interface InsertMenuProps {
    editor: Editor;
    onPickImage: () => void;
    onDraftWithAi: () => void;
    aiBusy: boolean;
}

/** Shown at the start of an empty line: one click to start a heading, list, table, image… or let AI continue. */
export function InsertMenu({ editor, onPickImage, onDraftWithAi, aiBusy }: InsertMenuProps) {
    const items: { label: string; icon?: IconName; text?: string; run: () => void }[] = [
        { label: 'Heading', text: 'H2', run: () => editor.chain().focus().setHeading({ level: 2 }).run() },
        { label: 'Subheading', text: 'H3', run: () => editor.chain().focus().setHeading({ level: 3 }).run() },
        { label: 'Bulleted list', icon: 'bulletList', run: () => editor.chain().focus().toggleBulletList().run() },
        { label: 'Numbered list', icon: 'orderedList', run: () => editor.chain().focus().toggleOrderedList().run() },
        { label: 'Quote', icon: 'quote', run: () => editor.chain().focus().toggleBlockquote().run() },
        { label: 'Table', icon: 'table', run: () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
        { label: 'Image', icon: 'image', run: onPickImage },
        { label: 'Divider', icon: 'divider', run: () => editor.chain().focus().setHorizontalRule().run() },
    ];

    return (
        <FloatingMenu
            editor={editor}
            options={MENU_OPTIONS}
            shouldShow={shouldShowInsertMenu}
            className="insert-menu"
        >
            {items.map(it => (
                <button
                    key={it.label}
                    type="button"
                    className="insert-menu__btn"
                    onMouseDown={e => e.preventDefault()}
                    onClick={it.run}
                    title={it.label}
                    aria-label={it.label}
                >
                    {it.icon ? <Icon name={it.icon} size={14} /> : <span className="insert-menu__text">{it.text}</span>}
                </button>
            ))}
            <span className="insert-menu__divider" />
            <button
                type="button"
                className="insert-menu__btn insert-menu__btn--ai"
                onMouseDown={e => e.preventDefault()}
                onClick={onDraftWithAi}
                disabled={aiBusy}
                title="Continue writing with AI from what's above"
            >
                <Icon name="sparkle" size={14} /> Continue
            </button>
        </FloatingMenu>
    );
}
