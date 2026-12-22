import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import bidiFactory from 'bidi-js';
import PDFDocument from 'pdfkit';
import writeXlsxFile, { type Cell, type SheetData } from 'write-excel-file/node';

export type ReportCells = (string | null)[][];
const fontName = 'Vazirmatn[wght].ttf';
const apiRoot = resolve(__dirname, '../../..');
const bidi = bidiFactory();
const shaping = { features: [], lineBreak: false };

function spreadsheetCell(
  value: string | null,
  index: number,
  money: Set<number>,
  header: boolean,
): Cell {
  if (value === null) return null;
  if (!header && money.has(index) && /^-?\d{1,15}$/.test(value)) {
    return { type: Number, value: Number(value), format: '#,##0;[Red]-#,##0' };
  }
  // Excel stores up to 15 significant digits. Longer amounts remain exact text.
  const text = Array.from(value)
    .filter((character) => {
      const code = character.codePointAt(0)!;
      return (
        code === 9 ||
        code === 10 ||
        code === 13 ||
        (code >= 32 && code !== 0xfffe && code !== 0xffff)
      );
    })
    .join('');
  return header ? { value: text, type: String, fontWeight: 'bold' } : { value: text, type: String };
}

export function excelFile(info: ReportCells, rows: ReportCells, moneyColumns: number[]) {
  const money = new Set(moneyColumns);
  const data: SheetData = rows.map((row, at) =>
    row.map((value, index) => spreadsheetCell(value, index, money, at === 0)),
  );
  return writeXlsxFile([info, data], {
    buffer: true,
    sheets: ['مشخصات گزارش', 'داده‌ها'],
    columns: [[{ width: 29 }, { width: 38 }], rows[0].map(() => ({ width: 31 }))],
    rightToLeft: true,
    stickyRowsCount: 1,
  });
}

export async function pdfFile(info: ReportCells, rows: ReportCells, widths: number[]) {
  const font = await readFile(resolve(apiRoot, 'assets', fontName)).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return readFile(resolve(apiRoot, '../admin/src/assets/fonts', fontName));
    },
  );
  const pdf = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32, lang: 'fa' });
  const out: Buffer[] = [];
  const result = new Promise<Buffer>((done, fail) => {
    pdf.on('data', (chunk: Buffer) => out.push(chunk));
    pdf.on('end', () => done(Buffer.concat(out)));
    pdf.on('error', fail);
  });
  pdf.font(font);
  const margin = 32;
  const totalWidth = pdf.page.width - margin * 2;
  let y = margin;
  function render(row: (string | null)[], proportions: number[], heading = false) {
    pdf.fontSize(heading ? 10 : 9);
    const lineHeight = pdf.currentLineHeight(true) + 2;
    const cells = row.map((value, i) =>
      pdfLines(pdf, value || '—', totalWidth * proportions[i] - 10),
    );
    const height = Math.max(...cells.map((cell) => cell.length)) * lineHeight + 9;
    if (y + height > pdf.page.height - margin) {
      pdf.addPage();
      y = margin;
      if (!heading) render(rows[0], widths, true);
    }
    if (heading) pdf.rect(margin, y, totalWidth, height).fill('#E9F0FF');
    let edge = pdf.page.width - margin;
    for (const [i, lines] of cells.entries()) {
      for (const [line, runs] of lines.entries()) {
        let x = edge - 5 - runs.reduce((sum, run) => sum + run.width, 0);
        for (const run of runs) {
          pdf.fillColor('#13213B').text(run.text, x, y + 4 + line * lineHeight, shaping);
          x += run.width;
        }
      }
      edge -= totalWidth * proportions[i];
    }
    y += height;
    pdf
      .moveTo(margin, y)
      .lineTo(pdf.page.width - margin, y)
      .strokeColor('#DCE3ED')
      .stroke();
  }
  for (const row of info) render(row, [0.32, 0.68]);
  y += 12;
  rows.forEach((row, index) => render(row, widths, index === 0));
  pdf.end();
  return result;
}

function pdfLines(pdf: PDFKit.PDFDocument, text: string, width: number) {
  const lines: string[] = [];
  let current = '';
  for (const word of text.trim().split(/\s+/u)) {
    const next = current ? current + ' ' + word : word;
    if (pdf.widthOfString(next, shaping) <= width) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    current = '';
    for (const character of word) {
      if (current && pdf.widthOfString(current + character, shaping) > width) {
        lines.push(current);
        current = '';
      }
      current += character;
    }
  }
  if (current) lines.push(current);
  return lines.map((line) => {
    const levels = bidi.getEmbeddingLevels(line);
    const visual = bidi.getReorderedIndices(line, levels);
    const runs: { text: string; width: number }[] = [];
    let start = 0;
    while (start < visual.length) {
      const odd = levels.levels[visual[start]] % 2 === 1;
      const step = odd ? -1 : 1;
      let end = start + 1;
      while (
        end < visual.length &&
        visual[end] === visual[end - 1] + step &&
        levels.levels[visual[end]] === levels.levels[visual[start]]
      )
        end++;
      const indexes = visual.slice(start, end);
      if (odd) indexes.reverse();
      const text = indexes.map((index) => line[index]).join('');
      runs.push({ text, width: pdf.widthOfString(text, shaping) });
      start = end;
    }
    return runs;
  });
}
