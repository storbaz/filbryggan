const any = /^[\w-]{3,35}$/;
const id = (name, rule, label, help) => ({ name, rule, label, help });
const town = id("town", /\S/, "Företagets ort", "Swedbank kräver ort både för er och för leverantörerna.");

const many = { room: { bg: 90, pg: 90 }, loose: { bg: 91, pg: 91 }, rows: { bg: 4, pg: 4 } };

// Lo que cambia entre bancos en un pago nacional a bankgiro o plusgiro (pain.001.001.03).
// room: cuántas facturas y abonos caben en un mismo pago; a partir de "loose" el banco los quiere como líneas de texto de 35 letras.
// free: una factura sin OCR va como texto y no como campo propio. rows: líneas de texto que admite un pago.
const banks = {
  seb: { name: "SEB", bic: "ESSESESS", scheme: "CUST", service: "<Prtry>MPNS</Prtry>", bg: "9900", pg: "9960", room: { bg: 90, pg: 3 }, loose: { bg: 91, pg: 2 }, rows: { bg: 4, pg: 3 }, fields: [id("signer", /^(\w{10}|\w{14})$/, "Kundnummer i EDI-avtalet", "10 eller 14 tecken, står i avtalet med SEB.")] },
  handelsbanken: { name: "Handelsbanken", bic: "HANDSESS", scheme: "BANK", service: "<Cd>NURG</Cd>", purpose: "SUPP", bg: "9900", pg: "9500", free: true, room: { bg: 14, pg: 8 }, loose: { bg: 6, pg: 2 }, rows: { bg: 14, pg: 8 }, fields: [id("signer", any, "SHB-nummer eller organisationsnummer", "Det nummer som filavtalet är registrerat på.")] },
  nordea: { name: "Nordea", bic: "NDEASESS", scheme: "CUST", debtor: "BANK", service: "<Cd>NURG</Cd>", purpose: "SUPP", bg: "9900", pg: "9960", country: true, ...many, fields: [id("signer", any, "Signer ID", "Står i avtalet om filöverföring."), id("agreement", any, "Avtalsnummer (CCM)", "Avtalet som kontot är kopplat till.")] },
  danske: { name: "Danske Bank", bic: "DABASESX", scheme: "CUST", service: "<Cd>NURG</Cd>", agent: "DABASESX", country: true, free: true, room: { bg: 15, pg: 10 }, loose: { bg: 2, pg: 2 }, rows: { bg: 15, pg: 10 }, fields: [id("signer", any, "Kund- eller avtalsnummer", "Numret för filtjänsten hos Danske Bank.")] },
  lansforsakringar: { name: "Länsförsäkringar Bank", bic: "ELLFSESS", bg: "9900", pg: "9960", free: true, ...many, fields: [id("signer", /^16\d{10}$/, "Kundnummer", "16 följt av organisationsnumret, tolv siffror.")] },
  swedbank: { name: "Swedbank och sparbankerna", bic: "SWEDSESS", scheme: "BANK", debtor: "BANK", service: "<Cd>NURG</Cd>", purpose: "SUPP", bg: "9900", pg: "9960", country: true, town: true, own: true, ...many, fields: [id("signer", /^06\d{10}[A-Z]\d{3}$/, "Filkommunikationsavtal", "16 tecken, till exempel 065566778899F001."), id("agreement", /^06\d{10}B\d{3}$/, "Betalavtal", "16 tecken, till exempel 065566778899B001."), town] },
};
// Código de banco del IBAN, según la tabla de Bankinfrastruktur del 26 de noviembre de 2026.
const codes = { 120: "danske", 918: "danske", 300: "nordea", 950: "nordea", 500: "seb", 600: "handelsbanken", 800: "swedbank", 930: "swedbank", 902: "lansforsakringar" };
export const bankNames = Object.values(banks).map((b) => b.name);

export const cleanIban = (s) => String(s ?? "").replace(/\s/g, "").toUpperCase();
export function validIban(iban) {
  if (!/^SE\d{22}$/.test(iban)) return false;
  let rest = 0;
  for (const c of `${iban.slice(4)}2814${iban.slice(2, 4)}`) rest = (rest * 10 + Number(c)) % 97;
  return rest === 1;
}
export const bankOf = (value) => { const iban = cleanIban(value); return validIban(iban) ? banks[codes[iban.slice(4, 7)]] : undefined; };

// Juego de caracteres que admiten los bancos suecos; lo demás se sustituye antes de que el banco lo rechace.
const clean = (s) => [...String(s).normalize("NFC").replace(/&/g, "+").replace(/[’‘´`]/g, "'").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim()].map((c) => {
  if (/[A-Za-z0-9ÅÄÖåäö/\-?:().,'+ ]/.test(c)) return c;
  const base = c.normalize("NFD")[0];
  return /[A-Za-z]/.test(base) ? base : c === "_" ? "-" : "?";
}).join("");
const text = (s, size) => clean(s).slice(0, size).trim();
const kronor = (ore) => `${Math.floor(ore / 100)}.${String(ore % 100).padStart(2, "0")}`;
const tag = (name, inner) => (inner ? `<${name}>${inner}</${name}>` : "");
const sek = (name, ore) => `<${name} Ccy="SEK">${kronor(ore)}</${name}>`;

export function hash(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).toUpperCase().padStart(11, "0");
}

const line = (x) => [`${x.credit ? "KREDIT " : ""}${x.ref} ${kronor(x.ore)}`, `${x.ref} ${x.credit ? "-" : ""}${kronor(x.ore)}`, `${x.credit ? "-" : ""}${x.ref}`].map((l) => clean(l)).find((l) => l.length <= 35);
function structured(x, amounts) {
  const paid = amounts ? tag("RfrdDocAmt", x.credit ? sek("CdtNoteAmt", x.ore) : sek("RmtdAmt", x.ore)) : "", kind = (code) => tag("Tp", tag("CdOrPrtry", tag("Cd", code)));
  return tag("Strd", x.ocr ? paid + tag("CdtrRefInf", kind("SCOR") + tag("Ref", x.ref)) : tag("RfrdDocInf", kind(x.credit ? "CREN" : "CINV") + tag("Nb", text(x.ref, 25))) + paid);
}
function wrap(s) {
  const lines = [];
  for (const word of clean(s).split(" ").filter(Boolean)) {
    if (lines.length && lines.at(-1).length + word.length < 35) lines[lines.length - 1] += ` ${word}`;
    else for (let i = 0; i < word.length; i += 35) lines.push(word.slice(i, i + 35));
  }
  return lines;
}
// lost: parte del texto del fichero antiguo no cabe en lo que admite el banco.
export function remittance({ items, kind }, bank) {
  const [x] = items, info = items.some((i) => i.info.length);
  if (items.length > 1) return { xml: items.length >= bank.loose[kind] ? items.map((i) => tag("Ustrd", line(i))).join("") : items.map((i) => structured(i, true)).join(""), lost: info };
  if (x.ref && (x.ocr || !bank.free)) return { xml: structured(x, bank.own), lost: info };
  const lines = wrap([x.ref, ...x.info].join(" "));
  return { xml: lines.slice(0, bank.rows[kind]).map((l) => tag("Ustrd", l)).join(""), lost: lines.length > bank.rows[kind] };
}

const address = (place, bank) => (bank.country ? tag("PstlAdr", tag("TwnNm", text(place ?? "", 35)) + "<Ctry>SE</Ctry>") : "");
const party = (value, scheme) => tag("Id", tag("OrgId", tag("Othr", tag("Id", value) + (scheme ? tag("SchmeNm", tag("Cd", scheme)) : ""))));
const other = (value, scheme) => tag("Id", tag("Othr", tag("Id", value) + tag("SchmeNm", scheme)));
const agent = (bank, extra = "") => tag("FinInstnId", tag("BIC", bank.bic) + extra);
const danskeCountry = "<PstlAdr><Ctry>SE</Ctry></PstlAdr>";

export function writePain001({ bank, company, sender, orders, created }) {
  const orgId = company.org.replace(/\D/g, ""), iban = cleanIban(company.iban), extra = bank.agent ? danskeCountry : "";
  // Mismo contenido, mismo identificador: así el banco reconoce un fichero enviado dos veces.
  const seed = hash(JSON.stringify([bank.bic, iban, company.signer, company.agreement, company.name, orders.map((o) => [o.kind, o.to, o.date, o.name, o.town, o.items.map((x) => [x.ref, x.ore, x.credit, x.ocr, x.info])])]));
  const id = `FB${seed}`, batches = new Map();
  // Swedbank carga los pagos a bankgiro en el bankgiro propio y los demás en la cuenta; los otros bancos, todo en la cuenta.
  for (const o of orders) { const key = `${o.date} ${bank.own && o.kind === "bg" ? "giro" : "iban"}`; batches.set(key, [...(batches.get(key) ?? []), o]); }
  const total = (list) => tag("NbOfTxs", String(list.length)) + tag("CtrlSum", kronor(list.reduce((s, o) => s + o.ore, 0)));
  let serial = 0;
  const transfer = (o) => {
    serial++;
    const ref = `${id}-${serial}`, clearing = tag("ClrSysMmbId", tag("ClrSysId", tag("Cd", "SESBA")) + tag("MmbId", bank[o.kind]));
    return tag("CdtTrfTxInf", tag("PmtId", tag("InstrId", ref) + tag("EndToEndId", ref)) + tag("Amt", sek("InstdAmt", o.ore))
      + tag("CdtrAgt", tag("FinInstnId", bank.agent ? tag("BIC", bank.agent) + danskeCountry : clearing))
      + tag("Cdtr", tag("Nm", text(o.name, 70)) + address(o.town, bank))
      + tag("CdtrAcct", other(o.to, o.kind === "bg" ? "<Prtry>BGNR</Prtry>" : "<Cd>BBAN</Cd>")) + tag("RmtInf", remittance(o, bank).xml));
  };
  const blocks = [...batches].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, list], i) => {
    const [date, from] = key.split(" "), type = tag("SvcLvl", bank.service) + tag("CtgyPurp", tag("Cd", bank.purpose));
    return tag("PmtInf", tag("PmtInfId", `${id}-P${i + 1}`) + "<PmtMtd>TRF</PmtMtd>" + total(list) + tag("PmtTpInf", type) + tag("ReqdExctnDt", date)
      + tag("Dbtr", tag("Nm", text(company.name, 70)) + address(company.town, bank) + party(bank.debtor ? company.agreement : orgId, bank.debtor))
      + tag("DbtrAcct", from === "giro" ? other(sender, "<Prtry>BGNR</Prtry>") : tag("Id", tag("IBAN", iban))) + tag("DbtrAgt", agent(bank, extra)) + list.map(transfer).join(""));
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03"><CstmrCdtTrfInitn>${tag("GrpHdr", tag("MsgId", id) + tag("CreDtTm", created) + total(orders) + tag("InitgPty", tag("Nm", text(company.name, 70)) + party(company.signer.trim(), bank.scheme)))}${blocks.join("")}</CstmrCdtTrfInitn></Document>\n`.replace(/></g, ">\n<");
}
