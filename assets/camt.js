import { all, parseXml, text } from "./xml.js";

export class FileError extends Error { constructor(code) { super(code); this.code = code; } }

export function decodeFile(bytes) {
  const start = new TextDecoder("latin1").decode(bytes.subarray(0, 200));
  const encoding = start.match(/encoding=["']([\w-]+)["']/)?.[1] ?? "utf-8";
  try { return new TextDecoder(encoding).decode(bytes); } catch { throw new FileError("xml"); }
}

// Importes en öre, sin pasar por decimales binarios.
export function toOre(value) {
  const m = String(value).trim().match(/^(\d{1,15})(?:\.(\d*))?$/);
  if (!m || /[1-9]/.test((m[2] ?? "").slice(2))) return NaN;
  return Number(m[1]) * 100 + Number((m[2] ?? "").slice(0, 2).padEnd(2, "0"));
}

const amountOf = (node, ...paths) => {
  for (const path of paths) { const found = all(node, path)[0]; if (found) return { ore: toOre(found.text), currency: found.attrs.Ccy ?? "" }; }
};
const digits = (s) => s.replace(/\D/g, "");
export const bankgiro = (s) => { const n = digits(s ?? "").replace(/^0+/, ""); return n.length === 7 || n.length === 8 ? n : ""; };
const schemeId = (account, scheme) => all(account, "Id/Othr").find((o) => text(o, "SchmeNm/Prtry", "SchmeNm/Cd") === scheme);
const giroOf = (account) => bankgiro(text(schemeId(account, "BGNR"), "Id"));

function ownAccount(account) {
  const iban = text(account, "Id/IBAN").replace(/\s/g, "");
  return {
    giro: giroOf(account) || (text(account, "Tp/Prtry") === "BGNR" ? bankgiro(text(account, "Nm")) : ""),
    // IBAN sueco: SE, 2 de control, 3 del banco y 17 de la cuenta.
    number: /^SE\d{22}$/.test(iban) ? iban.slice(7).replace(/^0+/, "") : digits(text(schemeId(account, "BBAN"), "Id")),
  };
}

function payerOf(tx) {
  const party = all(tx, "RltdPties/Dbtr/Pty")[0] ?? all(tx, "RltdPties/Dbtr")[0], address = all(party, "PstlAdr")[0];
  const lines = all(address, "AdrLine").map((l) => l.text.trim()).filter(Boolean);
  let street = [text(address, "StrtNm"), text(address, "BldgNb")].filter(Boolean).join(" ");
  let postcode = text(address, "PstCd").replace(/\s/g, ""), town = text(address, "TwnNm");
  const last = lines.at(-1)?.match(/^(?:SE-?)?(\d{3}) ?(\d{2})\s+(\D.*)$/);
  if (last && !postcode && !town) { lines.pop(); postcode = last[1] + last[2]; town = last[3]; }
  street ||= lines.join(", ");
  const company = all(party, "Id/OrgId/Othr").map((o) => digits(text(o, "Id"))).find((n) => n.length === 10) ?? "";
  return {
    name: text(party, "Nm"), behalf: text(tx, "RltdPties/UltmtDbtr/Nm", "RltdPties/UltmtDbtr/Pty/Nm"),
    giro: giroOf(all(tx, "RltdPties/DbtrAcct")[0]), street, postcode, town, country: text(address, "Ctry"), company,
  };
}

function remittance(tx) {
  const info = all(tx, "RmtInf/Ustrd").map((u) => u.text.trim()).filter(Boolean), refs = [];
  for (const s of all(tx, "RmtInf/Strd")) {
    const ocr = text(s, "CdtrRefInf/Ref"), number = text(s, "RfrdDocInf/Nb"), credit = amountOf(s, "RfrdDocAmt/CdtNoteAmt");
    const part = credit ?? amountOf(s, "RfrdDocAmt/RmtdAmt");
    if (ocr || number || part) refs.push({ ref: ocr || number, ocr: !!ocr, credit: !!credit || text(s, "RfrdDocInf/Tp/CdOrPrtry/Cd") === "CREN", ore: part?.ore });
    if (ocr && number && ocr !== number) info.push(number);
    info.push(...all(s, "AddtlRmtInf").map((a) => a.text.trim()).filter(Boolean));
  }
  return { info, refs };
}

// Danske Bank escribe el bankgiro en el texto del apunte: "BANKGIRO 1966666 00001" (número y, si va agrupado, número de ingreso).
const label = (node) => text(node, "BkTxCd/Prtry/Cd").match(/^BANKGIRO\s+([\d-]{7,9})(?:\s+(\d{1,5}))?$/i);

function readEntry(entry, account) {
  const booked = amountOf(entry, "Amt"), status = text(entry, "Sts/Cd", "Sts"), txs = all(entry, "NtryDtls/TxDtls");
  const reference = text(entry, "AcctSvcrRef"), named = label(entry);
  const base = {
    ore: booked?.ore, account: account.number, reference, date: text(entry, "BookgDt/Dt", "BookgDt/DtTm", "ValDt/Dt", "ValDt/DtTm").slice(0, 10),
    deposit: Number(named?.[2] ?? (/^\d{1,5}$/.test(reference) ? reference : 0)), payments: [],
  };
  if (!booked || Number.isNaN(booked.ore) || !/^\d{4}-\d\d-\d\d$/.test(base.date)) throw new FileError("entry");
  const skip = (reason) => ({ ...base, currency: booked.currency, reason });
  if (text(entry, "CdtDbtInd") !== "CRDT") return skip("debit");
  if (status !== "BOOK") return skip("pending");
  if (/^(true|1)$/.test(text(entry, "RvslInd"))) return skip("reversal");
  if (booked.currency !== "SEK") return skip("currency");
  if (!txs.length) return skip("details");
  base.payments = txs.map((tx) => {
    const paid = amountOf(tx, "AmtDtls/TxAmt/Amt", "Amt", "AmtDtls/InstdAmt/Amt") ?? (txs.length === 1 ? booked : undefined);
    const sent = amountOf(tx, "AmtDtls/InstdAmt/Amt"), code = text(tx, "BkTxCd/Domn/Fmly/SubFmlyCd") || text(entry, "BkTxCd/Domn/Fmly/SubFmlyCd");
    return {
      ore: paid?.currency === "SEK" ? paid.ore : NaN, foreign: code === "XBCT" || (!!sent?.currency && sent.currency !== "SEK"),
      giro: giroOf(all(tx, "RltdPties/CdtrAcct")[0]) || bankgiro(label(tx)?.[1] ?? named?.[1]) || account.giro,
      clearing: text(tx, "Refs/ClrSysRef"), key: [reference, text(tx, "Refs/AcctSvcrRef"), text(tx, "Refs/EndToEndId"), text(tx, "Refs/PmtInfId"), text(tx, "Refs/MsgId")].join("|"),
      payer: payerOf(tx), ...remittance(tx),
    };
  });
  // Un fichero contable descuadrado es peor que uno incompleto: si las partes no suman el apunte, queda fuera y se avisa.
  if (base.payments.reduce((sum, p) => sum + p.ore, 0) !== booked.ore) return { ...skip("sum"), payments: [] };
  return base;
}

export function readCamt(source) {
  let root;
  try { root = parseXml(source.replace(/^\uFEFF/, "").trim()); } catch { throw new FileError("xml"); }
  const message = all(root, "BkToCstmrDbtCdtNtfctn")[0];
  if (!message) throw new FileError(all(root, "BkToCstmrStmt")[0] || all(root, "BkToCstmrAcctRpt")[0] ? "statement" : "type");
  const entries = all(message, "Ntfctn").flatMap((n) => { const account = ownAccount(all(n, "Acct")[0]); return all(n, "Ntry").map((e) => readEntry(e, account)); });
  if (!entries.length) throw new FileError("empty");
  return { created: text(message, "GrpHdr/CreDtTm"), entries };
}
