import { exampleCompany, exampleLb } from "./example-lb.js";
import { decodeLb } from "./lb.js";
import { bankNames, bankOf, cleanIban, hash } from "./pain001.js";
import { convertPayments, parseSuppliers, validOrg } from "./pay.js";
import { $, count, download, element, kr, license, onFile, say } from "./ui.js";

const form = $("tool"), company = $("company"), store = "filbryggan-betalningar", rows = 200;
const day = (offset = 0) => { const d = new Date(Date.now() + offset); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString(); };
const giro = (kind, n) => (kind === "bg" ? n.replace(/(\d{4})$/, "-$1") : n.replace(/(\d)$/, "-$1"));
const errors = {
  type: "Det här är inte en LB-fil med leverantörsbetalningar.",
  iso: "Det här är en XML-fil. Filen från det gamla programmet är en textfil som börjar med 11.",
  bgmax: "Det här är en BgMax-fil med inbetalningar. Den här sidan läser filer med utbetalningar.",
  empty: "Filen innehåller inga betalningar.",
  end: "Filen är avbruten: summaposten saknas. Skapa den på nytt i programmet.",
  total: "Summan eller antalet i filen stämmer inte med betalningarna. Därför konverteras inget.",
  currency: "Filen är i en annan valuta än kronor. Bara betalningar i kronor kan konverteras.",
  senders: "Filen har betalningar från flera bankgironummer. Skapa en fil per bankgiro.",
  date: "Ett betalningsdatum är ogiltigt eller saknas.",
  entry: "Ett belopp i filen går inte att läsa.",
  line: "En rad är längre än 80 tecken.",
  order: "Raderna i filen kommer i fel ordning.",
  record: "Filen innehåller en posttyp som inte går att konvertera.",
};
const reasons = {
  salary: "lön, görs i bankens tjänst för löner", account: "till bankkonto, inte bankgiro eller plusgiro", order: "utbetalningskort, finns inte i det nya formatet", number: "bankgiro eller plusgiro med fel kontrollsiffra", zero: "beloppet är noll",
  credit: "kreditnota eller avdrag som inte ryms i en betalning till samma leverantör. Ta upp den med leverantören",
};

const read = () => { try { return JSON.parse(localStorage.getItem(store)) ?? {}; } catch { return {}; } };
const empty = () => ({ company: {}, suppliers: {}, done: {} });
let source = "", name = "", demo = false, licensed = false, result = null, own = { ...empty(), ...read() }, data = own;
function save() { if (!demo) try { localStorage.setItem(store, JSON.stringify(own)); } catch { /* Navegación privada: los datos valen hasta cerrar la página. */ } }

const field = ({ name, label, help }, value) => {
  const l = element("label", label), input = element("input");
  input.name = name; input.autocomplete = "off"; input.spellcheck = false; input.value = value ?? "";
  l.append(input);
  if (help) { const note = element("small", help); note.id = `help-${name}`; input.setAttribute("aria-describedby", note.id); l.append(note); }
  return l;
};

function showCompany() {
  for (const key of ["name", "org", "iban"]) company.elements[key].value = data.company[key] ?? "";
  showBank();
}
function showBank() {
  const bank = bankOf(data.company.iban);
  $("bank").textContent = bank ? bank.name : cleanIban(data.company.iban).length < 24 ? "" : `Numret stämmer inte, eller så är banken inte med än. Fungerar med ${bankNames.join(", ")}.`;
  $("bank").className = bank || !data.company.iban ? "" : "warn";
  $("bank-fields").replaceChildren(...(bank?.fields ?? []).map((f) => field(f, data.company[f.name])));
}

function showSuppliers() {
  const { payees, bank } = result;
  $("suppliers").querySelector("thead tr").replaceChildren(...["Betalas till", "Leverantörens namn", ...(bank?.town ? ["Ort"] : []), "Referens"].map((h) => { const th = element("th", h); th.scope = "col"; return th; }));
  $("suppliers").querySelector("tbody").replaceChildren(...payees.map((p) => {
    const tr = element("tr"), number = `${p.kind === "bg" ? "Bankgiro" : "Plusgiro"} ${giro(p.kind, p.to)}`, th = element("th", number), last = element("td", p.ocr ? "" : "Fakturanummer eller text");
    th.scope = "row"; tr.dataset.key = p.key;
    const cell = (key, label) => { const td = element("td"), input = element("input"); input.name = key; input.value = p[key]; input.maxLength = key === "name" ? 70 : 35; input.autocomplete = "off"; input.setAttribute("aria-label", `${label}, ${number}`); if (key === "name" && p.hint) input.placeholder = p.hint; td.append(input); return td; };
    if (p.ocr) {
      const select = element("select");
      select.name = "type"; select.setAttribute("aria-label", `Referens, ${number}`);
      for (const [value, label] of [["", "OCR-nummer"], ["text", "Fakturanummer"]]) { const o = element("option", label); o.value = value; o.selected = p.type === value; select.append(o); }
      last.append(select);
    }
    tr.append(th, cell("name", "Namn"), ...(bank?.town ? [cell("town", "Ort")] : []), last);
    return tr;
  }));
}

function show() {
  $("result").hidden = $("steps").hidden = !result;
  if (!result) return;
  const { orders, payees, excluded, paid, xml, missing, bank } = result, dates = [...new Set(orders.map((o) => o.date))].sort();
  $("sum").textContent = orders.length ? `${kr(paid)} kr` : "Inget att konvertera";
  $("detail").textContent = orders.length ? `${count(orders.length, "betalning", "betalningar")} till ${count(payees.length, "leverantör", "leverantörer")}, betalas ${dates.length > 1 ? `${dates[0]} till ${dates.at(-1)}` : dates[0]}. Från bankgiro ${giro("bg", result.sender)}.` : "Se nedan varför.";
  const groups = new Map();
  for (const x of excluded) { const g = groups.get(x.reason) ?? groups.set(x.reason, { ore: 0, count: 0 }).get(x.reason); g.ore += x.ore; g.count++; }
  const left = [...groups].map(([reason, g]) => `${g.count} st, ${kr(g.ore)} kr: ${reasons[reason]}`);
  if (result.cancelled) left.push(`${count(result.cancelled, "makulering eller datumändring", "makuleringar eller datumändringar")}: gör dem i banken`);
  $("left").hidden = !left.length;
  $("left").querySelector("ul").replaceChildren(...left.map((l) => element("li", l)));
  const sent = !demo && own.done[hash(source)];
  $("sent").hidden = !sent;
  $("sent").textContent = sent ? `Den här filen har redan laddats ner, den ${sent}. Skicka den inte till banken två gånger.` : "";
  $("hints").hidden = !payees.some((p) => !p.name && p.hint);

  $("payments").querySelector("tbody").replaceChildren(...orders.slice(0, rows).map((o) => {
    const tr = element("tr"), who = element("th", o.name || `${o.kind === "bg" ? "Bankgiro" : "Plusgiro"} ${giro(o.kind, o.to)}`), ref = element("td", o.items.map((x) => (x.credit ? `−${x.ref}` : x.ref)).filter(Boolean).join(", ") || o.items[0].info[0] || "–"), when = element("td", o.date);
    who.scope = "row";
    if (o.items.length > 1) ref.append(element("small", o.items.map((x) => `${x.credit ? "−" : ""}${kr(x.ore)}`).join(" ")));
    if (o.lost) ref.append(element("small", "Hela meddelandet får inte plats i bankens format.", "warn"));
    if (o.items.some((x) => x.late)) when.append(element("small", "Datumet hade passerat", "warn"));
    tr.append(who, element("td", kr(o.ore)), ref, when);
    return tr;
  }));
  $("more").textContent = orders.length > rows ? `Visar de ${rows} första. Alla ${orders.length.toLocaleString("sv-SE")} kommer med i filen.` : "";

  const names = payees.filter((p) => p.missing).length, labels = { name: "företagsnamn", org: "organisationsnummer", iban: "IBAN", ...Object.fromEntries((bank?.fields ?? []).map((f) => [f.name, f.label.charAt(0).toLowerCase() + f.label.slice(1)])) };
  const gaps = [...missing.map((m) => labels[m]), ...(names ? [`uppgifter om ${count(names, "leverantör", "leverantörer")}`] : [])];
  $("gaps").textContent = !orders.length ? "" : gaps.length ? `Saknas: ${gaps.join(", ")}.` : `Klar för ${bank.name}: ${count(orders.length, "betalning", "betalningar")}, ${kr(paid)} kr.`;
  $("download").hidden = !(xml && (demo || licensed));
  $("download").textContent = demo ? "Ladda ner exemplet som pain.001" : "Ladda ner pain.001-filen";
  $("locked").hidden = !(xml && !demo && !licensed);
  $("lines").hidden = !(xml && (demo || licensed));
  $("lines").querySelector("pre").textContent = $("lines").hidden ? "" : xml;
}

function run(rebuild) {
  try {
    result = convertPayments(source, { ...data, today: day().slice(0, 10), created: day().slice(0, 19) });
    say(demo ? "Exempelfil med påhittade betalningar" : name);
    if (rebuild) showSuppliers();
  } catch (error) { result = null; say(errors[error.code] ? `${errors[error.code]}${error.row ? ` Rad ${error.row}.` : ""}` : "Något gick fel, så inget har konverterats. Skriv gärna till oss.", true); if (!error.code) console.error(error); }
  show();
}

function start(text, isDemo) {
  demo = isDemo; source = text;
  data = demo ? { ...empty(), company: { ...exampleCompany } } : own;
  $("import").value = ""; $("import-status").textContent = "";
  showCompany();
  run(true);
}
onFile(form, async (file) => { name = file.name; start(decodeLb(new Uint8Array(await file.arrayBuffer())), false); }, () => { result = null; say(errors.type, true); show(); });
$("demo").addEventListener("click", () => start(exampleLb(day().slice(0, 10)), true));

company.addEventListener("submit", (e) => e.preventDefault());
company.addEventListener("input", (e) => {
  const before = bankOf(data.company.iban);
  data.company[e.target.name] = e.target.value;
  if (e.target.name === "iban") showBank();
  save();
  run(bankOf(data.company.iban) !== before);
});
company.addEventListener("change", () => { const { org } = data.company; $("org-error").hidden = !org || validOrg(org); });

const supplier = (key) => (data.suppliers[key] ??= {});
$("suppliers").addEventListener("input", (e) => { supplier(e.target.closest("tr").dataset.key)[e.target.name] = e.target.value; save(); run(false); });
$("hints").addEventListener("click", () => { for (const p of result.payees) if (!p.name && p.hint) supplier(p.key).name = p.hint; save(); run(true); $("suppliers").querySelector("input").focus(); });
$("import").addEventListener("input", (e) => {
  const names = parseSuppliers(e.target.value, result.payees.map((p) => p.key)), added = Object.entries(names).filter(([key]) => !data.suppliers[key]?.name);
  for (const [key, value] of added) supplier(key).name = value;
  $("import-status").textContent = e.target.value.trim() ? `Hittade ${count(Object.keys(names).length, "leverantör", "leverantörer")}, ${added.length.toLocaleString("sv-SE")} nya.` : "";
  save(); run(true);
});
$("forget").addEventListener("click", () => {
  if (!confirm("Ta bort företagets och leverantörernas uppgifter från den här webbläsaren?")) return;
  own = empty(); if (!demo) data = own;
  try { localStorage.removeItem(store); } catch { /* No había nada guardado. */ }
  showCompany(); run(true);
});
$("download").addEventListener("click", () => {
  download(result.xml, `PAIN001_${day().slice(0, 19).replace(/\D/g, "")}.xml`, "application/xml", !demo);
  if (demo) return;
  own.done = Object.fromEntries([...Object.entries(own.done).slice(-199), [hash(source), day().slice(0, 10)]]);
  save();
});

form.hidden = false;
license(() => { licensed = true; show(); });
