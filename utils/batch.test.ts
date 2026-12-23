import { describe, expect, test } from 'bun:test';
import { combineDocuments, uniqueFileNames } from './batch';

describe('combineDocuments', () => {
  test('joins documents with a rule between them', () => {
    expect(combineDocuments(['# A\n\na\n', '# B\n\nb\n'])).toBe('# A\n\na\n\n---\n\n# B\n\nb\n');
  });
  test('skips empty documents', () => {
    expect(combineDocuments(['', '# A\n', '  \n'])).toBe('# A\n');
    expect(combineDocuments([])).toBe('');
  });
});

describe('uniqueFileNames', () => {
  test('numbers repeated titles', () => {
    expect(uniqueFileNames(['Notes', 'Other', 'notes', 'Notes'])).toEqual(['Notes.md', 'Other.md', 'notes (2).md', 'Notes (3).md']);
  });
  test('untitled pages get a default name', () => {
    expect(uniqueFileNames(['', ''])).toEqual(['page.md', 'page (2).md']);
  });
});
