import { fileNameFor } from './markdown';

export const DOCUMENT_SEPARATOR = '\n\n---\n\n';

/** Joins several clipped pages into one Markdown document. */
export function combineDocuments(documents: string[]): string {
  const parts = documents.map((d) => d.trim()).filter(Boolean);
  return parts.length ? parts.join(DOCUMENT_SEPARATOR) + '\n' : '';
}

/** File names for a batch download: one per title, with a number added to repeats. */
export function uniqueFileNames(titles: string[]): string[] {
  const seen = new Map<string, number>();
  return titles.map((title) => {
    const name = fileNameFor(title);
    const key = name.toLowerCase();
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    return count === 1 ? name : name.replace(/\.md$/, ` (${count}).md`);
  });
}
