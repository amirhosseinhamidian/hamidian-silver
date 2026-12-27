import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import bidiFactory from 'bidi-js';

const fontName = 'Vazirmatn[wght].ttf';
const apiRoot = resolve(__dirname, '../..');
const bidi = bidiFactory();
export const pdfTextOptions = { features: [], lineBreak: false };

export function readPersianPdfFont() {
  return readFile(resolve(apiRoot, 'assets', fontName)).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return readFile(resolve(apiRoot, '../admin/src/assets/fonts', fontName));
  });
}

export function readPersianPdfBoldFont() {
  return readFile(resolve(apiRoot, 'assets', 'Vazirmatn-Bold.ttf'));
}

export function pdfLines(
  pdf: PDFKit.PDFDocument,
  text: string,
  width: number,
  measure = (value: string) => pdf.widthOfString(value, pdfTextOptions),
) {
  const lines: string[] = [];
  let current = '';
  for (const word of text.trim().split(/\s+/u)) {
    const next = current ? current + ' ' + word : word;
    if (measure(next) <= width) {
      current = next;
      continue;
    }
    if (current) lines.push(current);
    current = '';
    for (const character of word) {
      if (current && measure(current + character) > width) {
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
      runs.push({ text, width: pdf.widthOfString(text, pdfTextOptions) });
      start = end;
    }
    return runs;
  });
}
