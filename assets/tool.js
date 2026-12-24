import { checkDigit } from "./bgmax.js";
import { bankgiro, decodeFile } from "./camt.js";
import { convert } from "./convert.js";
import { $, count, download, element, kr, license, onFile, say } from "./ui.js";

const form = $("tool"), rows = 200;
const errors = {
  xml: "Filen går inte att läsa. Hämta den på nytt från banken och öppna den utan att ändra i den.",
  type: "Det här är inte en camt.054-fil.",
  statement: "Det här är ett kontoutdrag (camt.053 eller camt.052). Hämta kreditaviseringen, camt.054, från banken i stället.",
  empty: "Filen innehåller inga betalningar.",
  entry: "En post i filen saknar giltigt belopp eller datum. Därför konverteras inget.",
  bgmax: "Det här är redan en BgMax-fil.",
};
const reasons = {
  giro: "saknar bankgironummer", foreign: "utlandsbetalning, ingick aldrig i BgMax", debit: "utbetalning", pending: "inte bokförd än", reversal: "återförd betalning",
  currency: "annan valuta än kronor", details: "banken har bara skickat totalsumman", sum: "delbeloppen stämmer inte med totalsumman",
};
const notes = { credit: "Kreditnotans belopp går inte ihop med betalningen. Den står som text.", long: "Referensen är längre än 25 tecken. Hela står som text.", text: "Meddelandet är för långt för BgMax och har kortats." };

let source = "", name = "", demo = false, result = null, licensed = false;
function show() {
  $("result").hidden = !result;
  if (!result) return;
  const { payments, excluded, ore, file, noAccount } = result;
  $("sum").textContent = file ? `${kr(ore)} kr` : "Inget att konvertera än";
  $("detail").textContent = file ? `${count(payments.length, "betalning", "betalningar")} i ${count(result.sections.length, "insättning", "insättningar")}, bokförda ${[...new Set(result.sections.map((s) => s.date))].sort().filter((d, i, a) => i === 0 || i === a.length - 1).join(" till ")}` : "Se nedan vad som saknas.";
  const groups = new Map();
  for (const x of excluded) { const id = x.reason + x.currency, g = groups.get(id) ?? groups.set(id, { ...x, ore: 0, count: 0 }).get(id); g.ore += x.ore; g.count += x.count; }
  $("left").hidden = !groups.size;
  $("left").querySelector("ul").replaceChildren(...[...groups.values()].map((g) => element("li", `${count(g.count, "betalning", "betalningar")}, ${kr(g.ore)} ${g.currency === "SEK" ? "kr" : g.currency}: ${reasons[g.reason]}`)));
  $("own").hidden = !groups.has("giroSEK") && !form.elements.giro.value;
  $("account").hidden = !file || !noAccount;
  $("table").hidden = !payments.length;
  $("table").querySelector("tbody").replaceChildren(...payments.slice(0, rows).map((p) => {
    const tr = element("tr"), ref = element("td", p.refs.map((r) => (r.credit ? `−${r.ref}` : r.ref)).filter(Boolean).join(", ") || p.plan.main[0].ref.trim() || "–"), who = element("th", p.payer.name || "Okänd betalare");
    who.scope = "row";
    for (const n of p.plan.notes) ref.append(element("small", notes[n], "warn"));
    tr.append(who, element("td", kr(p.ore)), ref, element("td", p.date));
    return tr;
  }));
  $("more").textContent = payments.length > rows ? `Visar de ${rows} första. Alla ${payments.length.toLocaleString("sv-SE")} kommer med i filen.` : "";
  $("lines").querySelector("pre").textContent = file && (demo || licensed) ? file.lines.join("\n") : "";
  $("lines").hidden = !(file && (demo || licensed));
  $("download").hidden = !(file && (demo || licensed));
  $("download").textContent = demo ? "Ladda ner exemplet som BgMax" : "Ladda ner BgMax-filen";
  $("locked").hidden = !(file && !demo && !licensed);
}

function run() {
  try {
    if (/^01BGMAX/.test(source)) throw { code: "bgmax" };
    const typed = form.elements.giro.value.trim(), giro = bankgiro(typed), valid = !typed || (giro && checkDigit(giro));
    $("giro-error").hidden = !!valid;
    form.elements.giro.setAttribute("aria-invalid", String(!valid));
    result = convert(source, valid ? giro : "");
    say(demo ? "Exempelfil med påhittade betalningar" : name);
  } catch (error) { result = null; say(errors[error.code] ?? "Något gick fel, så inget har konverterats. Skriv gärna till oss.", true); if (!error.code) console.error(error); }
  show();
}

async function open(file) {
  form.elements.giro.value = ""; demo = false; name = file.name;
  source = decodeFile(new Uint8Array(await file.arrayBuffer()));
  run();
}

onFile(form, open, () => { result = null; say(errors.xml, true); show(); });
form.elements.giro.addEventListener("input", run);
$("demo").addEventListener("click", async () => { form.elements.giro.value = ""; source = await (await fetch("assets/exempel-camt054.xml")).text(); demo = true; run(); });
$("download").addEventListener("click", () => download(result.file.bytes, `BGMAX_${result.created.slice(0, 19).replace(/\D/g, "")}.txt`, "text/plain", !demo));

form.hidden = false;
license(() => { licensed = true; show(); });
