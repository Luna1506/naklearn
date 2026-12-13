import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useMemo } from 'react';

/** Markdown → bereinigtes HTML. */
export function renderMarkdown(text: string): string {
  return DOMPurify.sanitize(marked.parse(text, { async: false, breaks: true }) as string);
}

export function Markdown({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => renderMarkdown(text), [text]);
  return <div className={`md ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Inline-Markdown (fett, kursiv, Code) ohne Absätze, z. B. für Optionen und Glossar. */
export function Rich({ text, as: Tag = 'span', className }: { text: string; as?: 'span' | 'p' | 'div' | 'h3'; className?: string }) {
  const html = useMemo(() => DOMPurify.sanitize(marked.parseInline(text, { async: false }) as string), [text]);
  return <Tag className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
