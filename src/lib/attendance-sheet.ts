// Reads an attendance sheet in the browser: .xlsx (first worksheet) or .csv.
// Returns one entry per data row with whatever of email / phone / name /
// status it could find. Works with a plain list or Zoom's participant report.
import { strFromU8, unzipSync } from "fflate";

export type SheetRow = { email: string; phone: string; name: string; status: string };

const MAX_ROWS = 3000;

// ---- .xlsx ---------------------------------------------------------------------------

const colIndex = (ref: string) => {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

function readXlsx(bytes: Uint8Array): string[][] {
  const files = unzipSync(bytes, {
    filter: (f) => (f.name.startsWith("xl/") && f.name.endsWith(".xml")) || f.name.endsWith(".rels"),
  });
  const xml = (name: string) =>
    files[name] ? new DOMParser().parseFromString(strFromU8(files[name]), "application/xml") : null;
  const text = (el: Element | null) => (el ? el.textContent ?? "" : "");

  // First worksheet: workbook.xml -> its relationship id -> the sheet file.
  let sheetPath = "xl/worksheets/sheet1.xml";
  const workbook = xml("xl/workbook.xml");
  const rels = xml("xl/_rels/workbook.xml.rels");
  const firstSheet = workbook?.getElementsByTagName("sheet")[0];
  const rid = firstSheet?.getAttribute("r:id") ?? firstSheet?.getAttributeNS(
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "id"
  );
  if (rid && rels) {
    for (const rel of Array.from(rels.getElementsByTagName("Relationship"))) {
      if (rel.getAttribute("Id") === rid) {
        const target = rel.getAttribute("Target") ?? "";
        sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
      }
    }
  }
  const sheet = xml(sheetPath);
  if (!sheet) throw new Error("Could not find a worksheet in this file.");

  const shared = xml("xl/sharedStrings.xml");
  const strings = shared
    ? Array.from(shared.getElementsByTagName("si")).map((si) =>
        Array.from(si.getElementsByTagName("t")).map((t) => t.textContent ?? "").join("")
      )
    : [];

  const rows: string[][] = [];
  for (const row of Array.from(sheet.getElementsByTagName("row"))) {
    const cells: string[] = [];
    for (const c of Array.from(row.getElementsByTagName("c"))) {
      const type = c.getAttribute("t");
      const v = text(c.getElementsByTagName("v")[0] ?? null);
      let value = v;
      if (type === "s") value = strings[Number(v)] ?? "";
      else if (type === "inlineStr") value = text(c.getElementsByTagName("t")[0] ?? null);
      cells[colIndex(c.getAttribute("r") ?? "A")] = value;
    }
    rows.push(Array.from(cells, (x) => (x ?? "").trim()));
    if (rows.length > MAX_ROWS) break;
  }
  return rows;
}

// ---- .csv ----------------------------------------------------------------------------

function readCsv(raw: string): string[][] {
  const textIn = raw.replace(/^﻿/, "");
  const firstLine = textIn.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = [",", ";", "\t"].sort(
    (a, b) => firstLine.split(b).length - firstLine.split(a).length
  )[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < textIn.length; i++) {
    const ch = textIn[i];
    if (quoted) {
      if (ch === '"' && textIn[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && textIn[i + 1] === "\n") i++;
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
      if (rows.length > MAX_ROWS) break;
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows;
}

// ---- Columns -------------------------------------------------------------------------

const IS = {
  email: (h: string) => /e-?mail/.test(h),
  phone: (h: string) => /phone|mobile|contact|whatsapp/.test(h),
  name: (h: string) => /name|student|participant/.test(h) && !/user ?name|file/.test(h),
  status: (h: string) => /status|attendance|present|p\s*\/\s*a/.test(h),
};

export async function readAttendanceSheet(file: File): Promise<SheetRow[]> {
  const lower = file.name.toLowerCase();
  let table: string[][];
  if (lower.endsWith(".xlsx")) {
    table = readXlsx(new Uint8Array(await file.arrayBuffer()));
  } else if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    table = readCsv(await file.text());
  } else if (lower.endsWith(".xls")) {
    throw new Error("Old .xls files are not supported. In Excel, use Save As > Excel Workbook (.xlsx) or CSV.");
  } else {
    throw new Error("Please upload an Excel (.xlsx) or CSV file.");
  }

  // The header is the first row (in the top 30) that names an email, phone or
  // name column; Zoom reports have a few lines about the meeting above it.
  const headerAt = table
    .slice(0, 30)
    .findIndex((r) => r.some((h) => IS.email(h.toLowerCase()) || IS.phone(h.toLowerCase()) || IS.name(h.toLowerCase())));
  if (headerAt < 0) {
    throw new Error("Could not find a column called Email, Phone or Name in the first rows of the sheet.");
  }
  const header = table[headerAt].map((h) => h.toLowerCase());
  const find = (test: (h: string) => boolean) => header.findIndex(test);
  const col = {
    email: find(IS.email),
    phone: find(IS.phone),
    name: find(IS.name),
    status: find(IS.status),
  };

  const out: SheetRow[] = [];
  for (const r of table.slice(headerAt + 1)) {
    const get = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
    const row = { email: get(col.email), phone: get(col.phone), name: get(col.name), status: get(col.status) };
    if (!row.email && !row.phone && !row.name) continue;
    out.push(row);
  }
  return out;
}
