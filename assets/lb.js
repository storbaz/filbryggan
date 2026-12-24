import { checkDigit } from "./bgmax.js";
import { FileError } from "./camt.js";

// Los programas de MS-DOS escriben las letras suecas de otra manera. La Ö de "LEVERANTÖRSBETALNINGAR", que está en todos los ficheros, dice cuál usan.
const dos = { "\x86": "å", "\x84": "ä", "\x94": "ö", "\x8f": "Å", "\x8e": "Ä", "\x99": "Ö", "\x82": "é", "\x90": "É", "\x81": "ü", "\x9a": "Ü" };
const swedish7 = { "}": "å", "{": "ä", "|": "ö", "]": "Å", "[": "Ä", "\\": "Ö", "`": "é", "@": "É", "~": "ü", "^": "Ü" };
export function decodeLb(bytes) {
  const raw = Array.from(bytes, (b) => String.fromCharCode(b)).join(""), letter = raw.match(/LEVERANT(.{1,2}?)RSBETALNINGAR/)?.[1];
  if (letter === "\xc3\x96") return new TextDecoder().decode(bytes);
  const map = letter === "\x99" ? dos : letter === "\\" ? swedish7 : null;
  return map ? raw.replace(/[^\x00-\x3f A-Za-z]/g, (c) => map[c] ?? c) : raw;
}

const real = (iso) => { const d = new Date(`${iso}T00:00:00Z`); return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === iso; };
const amount = (s) => { if (!/^ *\d+$/.test(s)) throw new FileError("entry"); return Number(s); };
const number = (s) => s.replace(/\D/g, "").replace(/^0+/, "");
export const giroNumber = (kind, n) => (kind === "bg" ? /^\d{7,8}$/ : /^\d{2,8}$/).test(n) && checkDigit(n);

// today: "AAAA-MM-DD", para los pagos marcados GENAST (lo antes posible).
export function readLb(source, today) {
  const lines = source.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/).map((l, i) => ({ text: l.replace(/[\s\x1a]+$/, ""), row: i + 1 })).filter((l) => l.text);
  if (/^01BGMAX/.test(lines[0]?.text)) throw new FileError("bgmax");
  if (/^</.test(lines[0]?.text)) throw new FileError("iso");
  if (!lines.length) throw new FileError("empty");
  const sections = [], cancelled = [];
  let section = null, last = null, sender = "";
  const fail = (code, row) => { const e = new FileError(code); e.row = row; throw e; };
  const date = (s, row) => {
    if (!s.trim()) return "";
    if (s.trim() === "GENAST") return today;
    const iso = `20${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 6)}`;
    return /^\d{6}$/.test(s) && real(iso) ? iso : fail("date", row);
  };

  for (const { text, row } of lines) {
    const code = text.slice(0, 2), at = (from, to) => text.padEnd(80).slice(from - 1, to);
    if (text.length > 80) fail("line", row);
    if (!section) {
      // 00 y 99 son el sello de seguridad que añadía el programa de envío a Bankgirot.
      if (code === "00" || code === "99") continue;
      if (code === "LB") { cancelled.push(row); continue; }
      if (code !== "11" || !/^LEVERANT.{1,2}RSBETALNINGAR/.test(at(19, 41))) fail(sections.length || cancelled.length ? "order" : "type", row);
      sender = number(at(3, 12));
      if (!["", "SEK"].includes(at(60, 62).trim())) fail("currency", row);
      section = { sender, date: date(at(41, 46), row), items: [], transfers: new Map(), fixed: false, count: 0, sum: 0 };
      last = null;
      continue;
    }
    const payee = at(3, 12), transfer = section.transfers.get(at(7, 12));
    if (code === "12") section.fixed ||= !!at(3, 52).trim();
    else if (code === "13") continue;
    else if (code === "40") section.transfers.set(at(7, 12), at(41, 41) === "L" ? "salary" : "account");
    else if (code === "26") { if (!transfer) section.transfers.set(at(7, 12), "order"); }
    else if (code === "27") { if (!transfer) fail("order", row); }
    else if (/^(1[4-7]|54)$/.test(code)) {
      const ore = amount(at(38, 49)), credit = /^1[5-7]$/.test(code), limit = /^1[67]$/.test(code), kind = code === "54" ? "pg" : payee.startsWith("0000") && transfer ? transfer : "bg";
      const when = section.date || date(at(50, 55), row) || fail("date", row);
      last = { kind, payee, to: kind === "bg" || kind === "pg" ? number(payee) : "", code, credit, ore, ref: at(13, 37).trim(), date: when < today && !limit ? today : when, late: when < today && !credit, note: at(61, 80).trim(), info: [], row };
      section.items.push(last);
      section.count++; section.sum += credit ? -ore : ore;
    } else if (code === "25" || code === "65") {
      if (!last || last.payee !== payee || (code === "65") !== (last.kind === "pg")) fail("order", row);
      const info = at(13, code === "25" ? 62 : 47).trim();
      if (info) last.info.push(info);
    } else if (code === "29") {
      const total = amount(at(21, 32)) * (at(33, 33) === "-" ? -1 : 1);
      if (number(at(3, 12)) !== section.sender || amount(at(13, 20)) !== section.count || total !== section.sum) fail("total", row);
      sections.push(section);
      section = null;
    } else fail("record", row);
  }
  if (section) throw new FileError("end");
  if (!sections.length) throw new FileError("empty");
  if (new Set(sections.map((s) => s.sender)).size > 1) throw new FileError("senders");
  return { sender, items: sections.flatMap((s) => s.items), cancelled: cancelled.length, fixed: sections.some((s) => s.fixed) };
}
