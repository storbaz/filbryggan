// Registros de 80 posiciones según el manual técnico "Bankgiro Inbetalningar" (Bankgirot, octubre de 2023).
const special = { "’": "'", "‘": "'", "“": '"', "”": '"', "–": "-", "—": "-", "ł": "l", "Ł": "L", "đ": "d", "Đ": "D", "ő": "ö", "Ő": "Ö", "ű": "ü", "Ű": "Ü", "€": "E" };
const latin = (s) => [...String(s).replace(/\s/g, " ")].map((c) => (c.codePointAt(0) < 256 ? c : special[c] ?? (c.normalize("NFD")[0].codePointAt(0) < 256 ? c.normalize("NFD")[0] : "?"))).join("");
const left = (s, size) => latin(s).slice(0, size).padEnd(size);
const right = (s, size) => latin(s).slice(0, size).padStart(size);
const zeros = (n, size) => { const s = String(n); if (!/^\d+$/.test(s) || s.length > size) throw new Error("field"); return s.padStart(size, "0"); };
const record = (...parts) => { const line = parts.join("").padEnd(80); if (line.length !== 80) throw new Error("record"); return line; };

export function checkDigit(number) {
  let sum = 0;
  for (let i = 0; i < number.length; i++) { const d = Number(number.at(-1 - i)) * (i % 2 ? 2 : 1); sum += d > 9 ? d - 9 : d; }
  return number.length > 1 && sum % 10 === 0;
}

// El mismo cobro recibe siempre el mismo número, para que el programa antiguo reconozca un fichero repetido.
function hash(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}
const free = (used, first, next) => { let n = first; while (used.has(n)) n = next(n); used.add(n); return n; };

function depositNumber(used, section) {
  const taken = used.get(section.giro) ?? used.set(section.giro, new Set()).get(section.giro);
  if (section.deposit && !taken.has(section.deposit)) { taken.add(section.deposit); return section.deposit; }
  // Único por bankgiro y año: día del año y dos cifras. Con más de cien ingresos en un día se usa el rango que queda libre.
  const day = (Date.parse(section.date) - Date.parse(`${section.date.slice(0, 4)}-01-01`)) / 864e5 + 1, seed = hash(section.reference + section.ore);
  for (let i = 0; i < 100; i++) { const n = day * 100 + ((seed + i) % 100); if (!taken.has(n)) { taken.add(n); return n; } }
  return free(taken, 36700 + (seed % 63300), (n) => (n === 99999 ? 36700 : n + 1));
}

const wrap = (s) => {
  const lines = [];
  for (const word of latin(s).split(/ +/)) {
    if (lines.length && lines.at(-1).length + word.length < 50) lines[lines.length - 1] += ` ${word}`;
    else for (let i = 0; i < Math.max(word.length, 1); i += 50) lines.push(word.slice(i, i + 50));
  }
  return lines;
};
const isOcr = (r) => r.ocr && /^\d{2,25}$/.test(r.ref) && checkDigit(r.ref);
const field = (r) => (isOcr(r) ? right(r.ref, 25) + "2" : left(r.ref, 25) + (r.ref ? "3" : "0"));
const kronor = (ore) => `${Math.floor(ore / 100)},${String(ore % 100).padStart(2, "0")}`;

// Reparte un pago en registros 20 (cobro), 21 (abono) y 22 (más referencias).
export function plan(payment) {
  const { refs, ore } = payment, info = [...payment.info], notes = [];
  const sum = refs.reduce((s, r) => s + (r.credit ? -r.ore : r.ore), 0);
  let main, extra = [];
  if (refs.length > 1 && sum === ore) {
    main = [...refs.filter((r) => !r.credit), ...refs.filter((r) => r.credit)].map((r) => ({ ...r, type: r.credit ? 21 : 20 }));
  } else {
    const invoices = refs.filter((r) => !r.credit && r.ref);
    for (const r of refs.filter((r) => r.credit)) info.push(`KREDIT ${r.ref}${r.ore ? ` ${kronor(r.ore)}` : ""}`);
    if (refs.some((r) => r.credit)) notes.push("credit");
    const joined = invoices.map((r) => r.ref).join(" ");
    if (invoices.length > 1) { extra = invoices; main = [{ type: 20, ore, ref: joined.length > 25 ? "" : joined }]; }
    else {
      // Sin referencia aparte, un texto corto suele ser el número de factura: se copia donde lo busca el programa antiguo.
      const short = payment.info.length === 1 ? payment.info[0].replace(/^\/DOC\/(?=[^/\s]+$)/, "") : "";
      main = [{ type: 20, ore, ...(invoices[0] ?? { ref: short.length <= 25 ? short : "" }), ore }];
    }
  }
  for (const r of [...main, ...extra]) if (r.ref.length > 25) { info.push(r.ref); notes.push("long"); }
  const lines = info.flatMap(wrap);
  if (lines.length > 90) notes.push("text");
  return { main, extra, lines: lines.slice(0, 90), notes: [...new Set(notes)] };
}

export function writeBgmax({ created, sections }) {
  const stamp = created.match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.(\d{1,6}))?/);
  if (!stamp || !sections.length) throw new Error("header");
  const out = [record("01", left("BGMAX", 20), "01", ...stamp.slice(1, 7), (stamp[7] ?? "").padEnd(6, "0"), "P")];
  const count = { 20: 0, 21: 0, 22: 0 }, serials = new Set(), deposits = new Map();
  for (const s of sections) {
    let records = 0;
    out.push(record("05", zeros(s.giro, 10), " ".repeat(10), "SEK"));
    for (const p of s.payments) {
      const { main, extra, lines } = plan(p), { payer } = p, giro = zeros(payer.giro || 0, 10), channel = payer.giro ? "2" : "1";
      main.forEach((r, i) => {
        const own = i === 0 && /^\d{1,12}$/.test(p.clearing) && Number(p.clearing) ? Number(p.clearing) : 1 + (hash(`${p.key}|${s.date}|${r.ore}|${r.ref}|${i}`) % 999999999998);
        const serial = zeros(free(serials, own, (n) => (n % 999999999999) + 1), 12);
        out.push(record(String(r.type), giro, field(r).slice(0, 25), zeros(r.ore, 18), field(r)[25], channel, serial, "0", r.type === 21 ? "0" : ""));
        count[r.type]++; records++;
        if (i === 0) {
          for (const e of extra) { out.push(record("22", giro, isOcr(e) ? right(e.ref, 25) : left(e.ref, 25), zeros(0, 18), isOcr(e) ? "2" : "4", channel, serial, "0")); count[22]++; }
          for (const line of lines) out.push(record("25", left(line, 50)));
        }
        if (payer.name) out.push(record("26", left(payer.name, 35), left(payer.name.length > 35 ? payer.name.slice(35) : payer.behalf, 35)));
        if (payer.street || payer.postcode || payer.town) {
          const abroad = payer.country && payer.country !== "SE" ? payer.country : "";
          out.push(record("27", left(payer.street, 35), left(payer.postcode, 9)), record("28", left(payer.town, 35), " ".repeat(35), left(abroad, 2)));
        }
        if (payer.company) out.push(record("29", zeros(payer.company, 12)));
      });
    }
    out.push(record("15", zeros(s.account || 0, 35), s.date.replaceAll("-", ""), zeros(depositNumber(deposits, s), 5), zeros(s.ore, 18), "SEK", zeros(records, 8)));
  }
  out.push(record("70", zeros(count[20], 8), zeros(count[21], 8), zeros(count[22], 8), zeros(sections.length, 8)));
  return { lines: out, bytes: Uint8Array.from(out.join("\r\n") + "\r\n", (c) => c.charCodeAt(0)) };
}
