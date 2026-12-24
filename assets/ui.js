import { activate, stored } from "./license.js";

export const $ = (id) => document.getElementById(id);
export const kr = (ore) => (ore / 100).toLocaleString("sv-SE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const count = (n, one, many) => `${n.toLocaleString("sv-SE")} ${n === 1 ? one : many}`;
export const element = (tag, content = "", className = "") => { const e = document.createElement(tag); e.textContent = content; if (className) e.className = className; return e; };
export function say(message, bad = false) { $("status").textContent = message; $("status").className = bad ? "warn" : ""; }

export function download(bytes, name, type, own) {
  const url = URL.createObjectURL(new Blob([bytes], { type })), a = element("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  if (own && $("report")) $("report").hidden = false;
}

export function onFile(form, open, fail) {
  form.elements.file.addEventListener("change", (e) => { const [file] = e.target.files; e.target.value = ""; if (file) open(file).catch(fail); });
  for (const type of ["dragover", "drop"]) form.addEventListener(type, (e) => { e.preventDefault(); if (type === "drop" && e.dataTransfer.files[0]) open(e.dataTransfer.files[0]).catch(fail); });
  form.addEventListener("submit", (e) => e.preventDefault());
}

export function license(granted) {
  // Sin formulario de clave, la página está en prueba gratuita.
  if (!$("key")) return granted();
  $("key").addEventListener("submit", async (e) => {
    e.preventDefault();
    const key = e.target.elements.key.value.trim(), answer = $("key-status");
    if (!key) return;
    answer.textContent = "Kontrollerar nyckeln…";
    const state = await activate(key);
    answer.textContent = { granted: "", denied: "Nyckeln gäller inte. Kontrollera att den är rätt inklistrad och att köpet inte har gått ut.", offline: "Det gick inte att kontrollera nyckeln. Försök igen om en stund." }[state];
    if (state === "granted") { granted(); $("download").focus(); }
  });
  stored().then((ok) => { if (ok) granted(); });
}
