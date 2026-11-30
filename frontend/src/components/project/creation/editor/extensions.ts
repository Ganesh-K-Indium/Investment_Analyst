import { Extension, type AnyExtension } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import { TextStyle } from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import { ResizableImage } from '../ResizableImage';
import { FontSize } from '../FontSize';

export interface ImageDropPasteOptions {
    /** Uploads the file and resolves to the URL to embed. */
    upload: (file: File) => Promise<string>;
    onError: (message: string) => void;
}

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

function imageFiles(list: FileList | null | undefined): File[] {
    return Array.from(list ?? []).filter(f => IMAGE_TYPES.includes(f.type));
}

async function insertImages(view: EditorView, files: File[], pos: number, opts: ImageDropPasteOptions) {
    for (const file of files) {
        try {
            const src = await opts.upload(file);
            const node = view.state.schema.nodes.image?.create({ src, alt: file.name });
            if (!node) return;
            const at = Math.min(pos, view.state.doc.content.size);
            view.dispatch(view.state.tr.insert(at, node));
            pos = at + node.nodeSize;
        } catch (e) {
            opts.onError(e instanceof Error ? e.message : 'Image upload failed');
        }
    }
}

/** Paste or drop image files straight into the report: they're uploaded and embedded where they land. */
export const ImageDropPaste = Extension.create<ImageDropPasteOptions>({
    name: 'imageDropPaste',
    addOptions() {
        return { upload: async () => { throw new Error('No uploader'); }, onError: () => {} };
    },
    addProseMirrorPlugins() {
        const opts = this.options;
        return [
            new Plugin({
                key: new PluginKey('imageDropPaste'),
                props: {
                    handlePaste(view, event) {
                        const files = imageFiles(event.clipboardData?.files);
                        if (!files.length) return false;
                        event.preventDefault();
                        void insertImages(view, files, view.state.selection.from, opts);
                        return true;
                    },
                    handleDrop(view, event) {
                        const files = imageFiles((event as DragEvent).dataTransfer?.files);
                        if (!files.length) return false;
                        event.preventDefault();
                        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
                        void insertImages(view, files, coords?.pos ?? view.state.selection.from, opts);
                        return true;
                    },
                },
            }),
        ];
    },
});

export function buildExtensions(imageOpts: ImageDropPasteOptions): AnyExtension[] {
    return [
        StarterKit.configure({
            // StarterKit v3 bundles Link and Underline; we configure our own below.
            link: false,
            underline: false,
        }),
        TextStyle,
        FontSize,
        Color,
        Highlight.configure({ multicolor: true }),
        Underline,
        TextAlign.configure({ types: ['heading', 'paragraph'] }),
        Table.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
        Link.configure({ openOnClick: false, autolink: true }),
        ResizableImage,
        Placeholder.configure({
            placeholder: ({ node }) => {
                if (node.type.name === 'heading') return 'Heading';
                return 'Write, paste, or drag clips here…';
            },
        }),
        ImageDropPaste.configure(imageOpts),
    ];
}
