import { plan, writeBgmax } from "./bgmax.js";
import { readCamt } from "./camt.js";

// ownGiro: el bankgiro que escribe el usuario cuando el banco no lo pone en el fichero (Nordea, por ejemplo).
export function convert(source, ownGiro = "") {
  const { created, entries } = readCamt(source), sections = [], excluded = [];
  let read = 0;
  for (const e of entries) {
    if (e.reason) { excluded.push({ reason: e.reason, ore: e.ore, count: 1, currency: e.currency }); continue; }
    read += e.ore;
    const groups = new Map();
    for (const p of e.payments) {
      const giro = p.giro || (p.foreign ? "" : ownGiro);
      if (giro) groups.set(giro, [...(groups.get(giro) ?? []), p]);
      else excluded.push({ reason: p.foreign ? "foreign" : "giro", ore: p.ore, count: 1, currency: "SEK" });
    }
    for (const [giro, payments] of groups) sections.push({ giro, payments, account: e.account, date: e.date, reference: e.reference, deposit: e.deposit, ore: payments.reduce((s, p) => s + p.ore, 0) });
  }
  const ore = sections.reduce((s, x) => s + x.ore, 0), left = excluded.filter((x) => x.reason === "foreign" || x.reason === "giro").reduce((s, x) => s + x.ore, 0);
  if (ore + left !== read) throw new Error("total");
  const payments = sections.flatMap((s) => s.payments.map((p) => ({ ...p, date: s.date, to: s.giro, plan: plan(p) })));
  return { created, sections, payments, excluded, ore, noAccount: sections.some((s) => !s.account), file: sections.length ? writeBgmax({ created, sections }) : null };
}
