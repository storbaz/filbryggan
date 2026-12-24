import { checkDigit } from "./bgmax.js";
import { giroNumber, readLb } from "./lb.js";
import { bankOf, remittance, writePain001 } from "./pain001.js";

const digits = (ref) => /^\d{2,25}$/.test(ref) && checkDigit(ref);
export const payeeKey = (p) => `${p.kind}${p.to}`;
// type: "ocr" o "text" si el usuario lo ha fijado para ese proveedor; vacío, decide el dígito de control.
export const isOcr = (ref, type) => digits(ref) && type !== "text";

const group = (items, key) => { const map = new Map(); for (const x of items) { const k = key(x); map.set(k, [...(map.get(k) ?? []), x]); } return map; };
const sum = (items) => items.reduce((s, x) => s + (x.credit ? -x.ore : x.ore), 0);

// Bankgirot descontaba los abonos solo. Los bancos no lo hacen, así que aquí se restan de un pago al mismo proveedor o se avisa.
function settle(items, room) {
  const orders = items.filter((x) => !x.credit).map((x) => ({ kind: x.kind, to: x.to, date: x.date, items: [x] })), left = [];
  for (const credit of items.filter((x) => x.credit)) {
    // 15 es un descuento para un día fijo; 16 y 17 valen hasta la fecha límite.
    const fits = (o) => o.kind === credit.kind && o.to === credit.to && (credit.code === "15" ? o.date === credit.date : o.date <= credit.date);
    const days = [...group(orders.filter(fits), (o) => o.date)].sort(([a], [b]) => (a < b ? -1 : 1));
    const covers = (list) => { const all = list.flatMap((o) => o.items); return sum(all) > credit.ore && all.length + 1 <= room[credit.kind]; };
    let done = false;
    for (const [, list] of days) {
      const one = list.filter((o) => covers([o])).sort((a, b) => sum(b.items) - sum(a.items))[0], used = one ? [one] : covers(list) ? list : null;
      if (!used) continue;
      used[0].items = [...used.flatMap((o) => o.items), credit];
      for (const o of used.slice(1)) orders.splice(orders.indexOf(o), 1);
      done = true;
      break;
    }
    if (!done) left.push(credit);
  }
  return { orders: orders.map((o) => ({ ...o, ore: sum(o.items) })), left };
}

// company: { name, org, iban, town, signer, agreement }. suppliers: { "bg50501055": { name, town, type } }.
export function convertPayments(source, { company = {}, suppliers = {}, today, created }) {
  const file = readLb(source, today), bank = bankOf(company.iban), excluded = [], wanted = [];
  for (const x of file.items) {
    const reason = x.kind !== "bg" && x.kind !== "pg" ? x.kind : !giroNumber(x.kind, x.to) ? "number" : !x.ore ? "zero" : "";
    if (reason) excluded.push({ ...x, reason }); else wanted.push(x);
  }
  const { orders, left } = settle(wanted, bank?.room ?? { bg: 90, pg: 90 });
  excluded.push(...left.map((x) => ({ ...x, reason: "credit" })));
  const paid = orders.reduce((s, o) => s + o.ore, 0);
  if (paid + sum(excluded) !== sum(file.items)) throw new Error("total");

  const payees = [...group(orders, payeeKey)].map(([key, list]) => {
    const known = suppliers[key] ?? {}, all = list.flatMap((o) => o.items);
    return { key, kind: list[0].kind, to: list[0].to, hint: all.find((x) => /\p{L}{3}/u.test(x.note))?.note ?? "", name: known.name ?? "", town: known.town ?? "", type: known.type ?? "", ocr: all.some((x) => digits(x.ref)), missing: !known.name?.trim() || (!!bank?.town && !known.town?.trim()) };
  });
  const ready = orders.map((o) => {
    const s = suppliers[payeeKey(o)] ?? {}, order = { ...o, name: s.name ?? "", town: s.town ?? "", items: o.items.map((x) => ({ ...x, ocr: isOcr(x.ref, s.type) })) };
    return { ...order, lost: !!bank && remittance(order, bank).lost };
  });
  const missing = companyGaps(company, bank);
  const complete = bank && !missing.length && payees.every((p) => !p.missing) && ready.length;
  return { sender: file.sender, bank, orders: ready, payees, excluded, missing, paid, cancelled: file.cancelled, fixed: file.fixed, xml: complete ? writePain001({ bank, company, sender: file.sender, orders: ready, created }) : null };
}

export function companyGaps(company, bank) {
  const gaps = [];
  if (!company.name?.trim()) gaps.push("name");
  if (!validOrg(company.org)) gaps.push("org");
  if (!bank) gaps.push("iban");
  else for (const field of bank.fields) if (!field.rule.test(String(company[field.name] ?? "").trim())) gaps.push(field.name);
  return gaps;
}
export const validOrg = (s) => { const n = String(s ?? "").replace(/\D/g, ""); return n.length === 10 && checkDigit(n); };

// Lista pegada desde Excel o desde el programa: una fila por proveedor con su número de giro y su nombre.
export function parseSuppliers(list, payees) {
  const names = {}, wanted = new Set(payees);
  for (const row of list.split(/\r\n|\n|\r/)) {
    const cells = row.split(/\t/.test(row) ? /\t/ : /;/.test(row) ? /;/ : /,/).map((c) => c.trim().replace(/^"|"$/g, "")), name = cells.find((c) => /\p{L}{2}/u.test(c) && !/^(bg|pg|bankgiro|plusgiro)\b[\s:]*[\d\s-]*$/i.test(c));
    if (!name) continue;
    for (const cell of cells) {
      const digits = cell.replace(/^(bg|pg|bankgiro|plusgiro)\b[\s:]*/i, "");
      if (!/^\d[\d\s-]{1,12}$/.test(digits)) continue;
      const n = digits.replace(/\D/g, "").replace(/^0+/, ""), kinds = /^\d{3,4}-\d{4}$/.test(digits) ? ["bg"] : /^[\d\s]+-\d$/.test(digits) ? ["pg"] : ["bg", "pg"].filter((k) => wanted.has(k + n));
      if (kinds.length === 1 && giroNumber(kinds[0], n)) names[kinds[0] + n] ??= name;
    }
  }
  return names;
}
