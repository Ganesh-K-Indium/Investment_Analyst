import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { DOMSerializer } from '@tiptap/pm/model';
import type { Editor } from '@tiptap/react';
import type { DraftItem } from '../../../../services/reportApi';

const SANITIZE_CONFIG = {
    ADD_TAGS: ['iframe'] as string[],
    ADD_ATTR: ['target'] as string[],
};

export function sanitizeHtml(html: string): string {
    return DOMPurify.sanitize(html, SANITIZE_CONFIG);
}

/** Research answers often link charts as [label](url); show those as images instead of links. */
export function processMarkdownContent(text: string): string {
    if (!text) return text;
    const imageUrlRegex = /\.(jpeg|jpg|gif|png|webp|svg)(\?.*)?(\s+.*)?$/i;
    return text.replace(/(^|[^!])\[([^\]]+)\]\(([^)]+)\)/g, (match, prefix, alt, url) => {
        if (imageUrlRegex.test(url) || url.includes('cloudinary.com') || url.includes('/charts/') || url.includes('generated_charts')) {
            return `${prefix}![${alt}](${url})`;
        }
        return match;
    });
}

export function markdownToHtml(md: string): string {
    return sanitizeHtml(marked.parse(processMarkdownContent(md)) as string);
}

/** The HTML a clip contributes to the report (image first, then its body). */
export function clipToHtml(item: Pick<DraftItem, 'html' | 'content' | 'image_url' | 'label'>): string {
    let out = '';
    if (item.image_url) out += `<img src="${item.image_url}" alt="${(item.label || 'Chart').replace(/"/g, '&quot;')}" />`;
    if (item.html) out += item.html;
    else if (item.content && item.content !== 'Comparison Chart') out += marked.parse(processMarkdownContent(item.content)) as string;
    return sanitizeHtml(out);
}

/** Tight HTML for setContent: whitespace between tags would otherwise become blank lines in the pre-wrap editor. */
export function compactHtml(html: string): string {
    return sanitizeHtml(html).replace(/>\s+</g, '><').trim();
}

export function selectionHtml(editor: Editor): string {
    const slice = editor.state.selection.content();
    const div = document.createElement('div');
    div.appendChild(DOMSerializer.fromSchema(editor.schema).serializeFragment(slice.content));
    return div.innerHTML;
}

export function selectionText(editor: Editor): string {
    const { from, to } = editor.state.selection;
    return editor.state.doc.textBetween(from, to, '\n');
}

/** Plain text around the selection, for the writing assistant's sense of tone and facts. */
export function surroundingText(editor: Editor, radius = 1500): string {
    const { from, to } = editor.state.selection;
    const size = editor.state.doc.content.size;
    return editor.state.doc.textBetween(Math.max(0, from - radius), Math.min(size, to + radius), '\n');
}

export function countWords(text: string): number {
    const trimmed = text.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
}
