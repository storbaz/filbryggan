const store = "filbryggan", week = 7 * 864e5, { organization, benefit } = JSON.parse(document.getElementById("polar").textContent);
const read = () => { try { return JSON.parse(localStorage.getItem(store)); } catch { return null; } };
const save = (value) => { try { localStorage.setItem(store, JSON.stringify(value)); } catch { /* Navegación privada: la clave vale hasta cerrar la página. */ } };

// "granted", "denied" u "offline". Solo se envía la clave; el fichero del banco nunca sale del navegador.
export async function check(key) {
  try {
    const answer = await fetch("https://api.polar.sh/v1/customer-portal/license-keys/validate", { method: "POST", credentials: "omit", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, organization_id: organization, benefit_id: benefit }), signal: AbortSignal.timeout(10000) });
    if (answer.status === 404 || answer.status === 422) return "denied";
    if (!answer.ok) return "offline";
    return (await answer.json()).status === "granted" ? "granted" : "denied";
  } catch { return "offline"; }
}

export async function activate(key) {
  const result = await check(key);
  if (result === "granted") save({ key, checked: Date.now() });
  return result;
}

export async function stored() {
  const saved = read();
  if (!saved?.key) return false;
  if (Date.now() - saved.checked < week) return true;
  const result = await activate(saved.key);
  if (result === "denied") localStorage.removeItem(store);
  return result !== "denied";
}
