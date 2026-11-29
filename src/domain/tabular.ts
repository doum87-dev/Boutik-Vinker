import { strFromU8, unzipSync } from "fflate";

/** A sheet as rows of text cells. The first row holds the column headers. */
export type Table = string[][];

/** Reads a CSV text. Detects ";" (Excel in French), "," or a tab, and handles quotes and a BOM. */
export function parseCsv(input: string): Table {
  const text = input.replace(/^﻿/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const counts = { ";": 0, ",": 0, "\t": 0 };
  let quoted = false;
  for (const char of firstLine) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && char in counts) counts[char as keyof typeof counts] += 1;
  }
  const delimiter = (Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] as ";" | "," | "\t") || ";";

  const rows: Table = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') inQuotes = false;
      else cell += char;
    } else if (char === '"') inQuotes = true;
    else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell);
      cell = "";
      rows.push(row);
      row = [];
    } else cell += char;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return dropEmptyRows(rows);
}

function dropEmptyRows(rows: Table): Table {
  return rows.filter((row) => row.some((cell) => cell.trim() !== ""));
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/g, "&");
}

function textOf(fragment: string): string {
  const parts = [...fragment.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((match) => decodeXml(match[1]));
  return parts.join("");
}

function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? "A";
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

/** Reads the first sheet of an .xlsx file (Excel, LibreOffice, Google Sheets). No formulas are evaluated: cached values are used. */
export function readXlsx(bytes: Uint8Array): Table {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error("Ce fichier n'est pas un classeur Excel (.xlsx) valide.");
  }
  const read = (path: string): string | null => (files[path] ? strFromU8(files[path]) : null);

  const shared: string[] = [];
  const sharedXml = read("xl/sharedStrings.xml");
  if (sharedXml) for (const match of sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(textOf(match[1]));

  const sheetPath =
    Object.keys(files)
      .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
      .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)?.[1]) - Number(/(\d+)\.xml$/.exec(b)?.[1]))[0] ?? null;
  const sheet = sheetPath ? read(sheetPath) : null;
  if (!sheet) throw new Error("Aucune feuille trouvée dans ce classeur.");

  const rows: Table = [];
  for (const rowMatch of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cellMatch[1];
      const body = cellMatch[2] ?? "";
      const ref = /\br="([A-Z]+\d+)"/i.exec(attrs)?.[1] ?? "A1";
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1];
      let value = "";
      if (type === "s") value = shared[Number(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1])] ?? "";
      else if (type === "inlineStr") value = textOf(body);
      else value = decodeXml(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "");
      cells[columnIndex(ref)] = value;
    }
    rows.push(Array.from(cells, (cell) => cell ?? ""));
  }
  return dropEmptyRows(rows);
}

/** Picks the reader from the file name. */
export async function readTableFile(file: { name: string; arrayBuffer(): Promise<ArrayBuffer> }): Promise<Table> {
  const buffer = await file.arrayBuffer();
  if (/\.xlsx$/i.test(file.name)) return readXlsx(new Uint8Array(buffer));
  if (/\.xls$/i.test(file.name)) throw new Error("Le format .xls n'est pas pris en charge. Enregistrez le fichier en .xlsx ou en CSV.");
  let text = new TextDecoder("utf-8").decode(buffer);
  // Excel in French saves "CSV" in Windows-1252 : the accents would come out as �.
  if (text.includes("�")) text = new TextDecoder("windows-1252").decode(buffer);
  return parseCsv(text);
}
