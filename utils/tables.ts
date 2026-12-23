/**
 * Tables as Markdown, without ever falling back to raw HTML.
 * Turndown rules wrap rows, cells and captions in the markers below; renderTable() then decides the shape.
 */
export const CELL_OPEN = '\x01';
export const CELL_CLOSE = '\x02';
export const ROW_OPEN = '\x03';
export const ROW_CLOSE = '\x04';
export const META_END = '\x05';
export const CAPTION_OPEN = '\x06';
export const CAPTION_CLOSE = '\x07';
const ANY_MARKER = /[\x01-\x07]/g;

export interface Cell {
  /** A th, or any cell inside thead. */
  header: boolean;
  /** Inside thead. */
  head?: boolean;
  colspan: number;
  rowspan: number;
  /** Markdown of the cell content. May span several lines. */
  text: string;
  /** True for the empty slots that stand in for a spanned or missing cell. */
  filler?: boolean;
  /** For a slot reached by a colspan: the text of the cell that spans it. */
  spanned?: string;
}

export function markCell(content: string, kind: 'head' | 'header' | 'data', colspan: number, rowspan: number): string {
  const letter = kind === 'head' ? 'T' : kind === 'header' ? 'H' : 'D';
  return `${CELL_OPEN}${letter}${colspan},${rowspan}${META_END}${content}${CELL_CLOSE}`;
}
export const markRow = (content: string) => `${ROW_OPEN}${content}${ROW_CLOSE}`;
export const markCaption = (content: string) => `${CAPTION_OPEN}${content}${CAPTION_CLOSE}`;
export const stripMarkers = (text: string) => text.replace(ANY_MARKER, '');

/** Reads the marked-up content of one table back into rows of cells. */
export function parseMarked(content: string): { rows: Cell[][]; caption: string } {
  const caption = (content.match(/\x06([\s\S]*?)\x07/)?.[1] ?? '').trim();
  const rows: Cell[][] = [];
  for (const row of content.matchAll(/\x03([\s\S]*?)\x04/g)) {
    const cells: Cell[] = [];
    for (const cell of row[1]!.matchAll(/\x01([THD])(\d+),(\d+)\x05([\s\S]*?)\x02/g)) {
      cells.push({
        header: cell[1] !== 'D',
        head: cell[1] === 'T',
        colspan: Math.min(Math.max(Number(cell[2]) || 1, 1), 50),
        rowspan: Math.min(Math.max(Number(cell[3]) || 1, 1), 200),
        text: cell[4]!.trim(),
      });
    }
    if (cells.length) rows.push(cells);
  }
  return { rows, caption };
}

/** One line for a cell: paragraphs are joined with spaces, list items with commas. */
function inline(text: string): string {
  let out = '';
  let afterItem = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const item = line.match(/^(?:[-*+]|\d+\.)\s+(.*)$/);
    const piece = item ? item[1]! : line;
    out += out === '' ? piece : (item && afterItem ? ', ' : ' ') + piece;
    afterItem = Boolean(item);
  }
  return out;
}
const escapePipes = (text: string) => text.replace(/\\?\|/g, (m) => (m.length === 2 ? m : '\\|'));
const hasCode = (text: string) => /^```/m.test(text);
const hasParagraphs = (text: string) => /\n\s*\n/.test(text);
const bold = (text: string) => (/^\*\*.*\*\*$/.test(text) || text === '' ? text : `**${text}**`);

/** Lays the cells out on a grid, putting empty filler cells where a colspan or rowspan reaches. */
function toGrid(rows: Cell[][]): Cell[][] {
  const grid: Cell[][] = rows.map(() => []);
  rows.forEach((row, r) => {
    let c = 0;
    for (const cell of row) {
      while (grid[r]![c]) c += 1;
      for (let dr = 0; dr < cell.rowspan && r + dr < rows.length; dr++) {
        for (let dc = 0; dc < cell.colspan; dc++) {
          grid[r + dr]![c + dc] =
            dr === 0 && dc === 0 ? cell : { ...cell, text: '', filler: true, spanned: dr === 0 ? cell.text : undefined };
        }
      }
      c += cell.colspan;
    }
  });
  const width = Math.max(0, ...grid.map((row) => row.length));
  for (const row of grid) {
    for (let c = 0; c < width; c++) row[c] ??= { header: false, colspan: 1, rowspan: 1, text: '', filler: true };
  }
  return grid;
}

function asList(rows: Cell[][]): string {
  return rows
    .map((row) => {
      const cells = row.filter((cell) => cell.text !== '');
      const [first, ...rest] = cells.map((cell) => inline(cell.text));
      if (first === undefined) return '';
      if (rest.length === 0) return `- ${cells[0]!.header ? bold(first) : first}`;
      if (cells[0]!.header && !cells[1]!.header) return `- ${bold(first.replace(/:$/, '') + ':')} ${rest.join(' · ')}`;
      return `- ${[first, ...rest].join(' · ')}`;
    })
    .filter(Boolean)
    .join('\n');
}

/**
 * How many leading rows are the header. A row counts when it is made only of header cells (an empty
 * corner cell in the first column is allowed). A body row that merely starts with a row-header th is data.
 * Rows after the first are merged into the header only when they sit in thead, or when the row above
 * has a cell spanning several columns, so that "Group" above "Column" reads "Group / Column".
 */
function countHeaderRows(grid: Cell[][]): number {
  const isHeaderRow = (row: Cell[]) =>
    row.some((cell) => cell.header && cell.text !== '') &&
    row.every((cell, c) => cell.header || cell.filler || (c === 0 && cell.text === ''));
  let count = 0;
  while (count < Math.min(3, grid.length - 1)) {
    const row = grid[count]!;
    if (!isHeaderRow(row)) break;
    if (count > 0) {
      const inHead = row.every((cell) => cell.head || cell.filler);
      const underGroup = grid[count - 1]!.some((cell) => cell.colspan > 1 && !cell.filler);
      if (!inHead && !underGroup) break;
    }
    count += 1;
  }
  return count;
}

function asGfm(grid: Cell[][]): string {
  const line = (cells: string[]) => `|${cells.map((cell) => (cell ? ` ${cell} ` : ' ')).join('|')}|`;
  const text = (cell: Cell) => escapePipes(inline(cell.text));
  const headerRows = countHeaderRows(grid);
  const header = grid[0]!.map((_cell, c) => {
    const parts: string[] = [];
    for (const row of grid.slice(0, headerRows)) {
      const part = escapePipes(inline(row[c]!.text || row[c]!.spanned || ''));
      if (part && !parts.includes(part)) parts.push(part);
    }
    return parts.join(' / ');
  });
  const body = grid.slice(headerRows);
  return [line(header), line(header.map(() => '---')), ...body.map((row) => line(row.map(text)))].join('\n');
}

/**
 * Chooses how to write a table:
 *  - layout tables (one column, role="presentation", or cells holding whole blocks): the cell contents, one after another;
 *  - label/value tables such as an infobox: a list of "**Label:** value" lines;
 *  - tables that are mostly spans: one list line per row, cells joined;
 *  - everything else: a GFM table, with spanned slots left empty.
 */
export function renderTable(rows: Cell[][], caption: string, presentation = false): string {
  const kept = rows.filter((row) => row.some((cell) => cell.text !== ''));
  const title = caption ? `**${inline(caption)}**\n\n` : '';
  if (kept.length === 0) return '';

  const cells = kept.flat();
  const single = kept.every((row) => row.length === 1);
  // Whole blocks in the cells mean a layout table: code anywhere, long text in a good share of the cells,
  // or several paragraphs per cell in a narrow table. Wide tables stay tables; their cells are put on one line.
  const widest = Math.max(...kept.map((row) => row.length));
  const share = (test: (text: string) => boolean) => cells.filter((cell) => test(cell.text)).length * 4 >= cells.length;
  const blocky = cells.some((cell) => hasCode(cell.text)) || share((text) => text.length > 600) || (widest <= 2 && share(hasParagraphs));
  if (presentation || single || blocky) {
    return (
      title +
      cells
        .map((cell) => (cell.header && !cell.text.includes('\n') ? bold(cell.text) : cell.text))
        .filter(Boolean)
        .join('\n\n')
    );
  }

  const grid = toGrid(kept);
  const width = grid[0]!.length;
  const pairs = kept.filter((row) => row.length === 2 && row[0]!.header && !row[1]!.header).length;
  const headerRowFirst = kept[0]!.length > 1 && kept[0]!.every((cell) => cell.header);
  if (width === 2 && !headerRowFirst && pairs >= 1 && pairs * 2 >= kept.filter((row) => row.length === 2).length) {
    return title + asList(kept);
  }

  const slots = grid.length * width;
  const fillers = grid.flat().filter((cell) => cell.filler).length;
  if (kept.length < 2 || fillers * 10 > slots * 4) return title + asList(kept);
  return title + asGfm(grid);
}
