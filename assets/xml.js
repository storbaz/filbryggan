const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const broken = () => new Error("xml");
const decode = (s) => s.replace(/&([^;\s&]*);?/g, (_, e) => {
  if (e[0] === "#") return String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  if (!(e in entities)) throw broken();
  return entities[e];
});
const local = (name) => name.slice(name.indexOf(":") + 1);

// Lector propio para que las pruebas de Node ejecuten el mismo código que el navegador. Es estricto: ante un XML roto falla, no adivina.
export function parseXml(source) {
  const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/gy;
  const top = { name: "", attrs: {}, text: "", kids: [] }, open = [top];
  while (token.lastIndex < source.length) {
    const m = token.exec(source);
    if (!m) throw broken();
    const here = open.at(-1);
    if (m[1] !== undefined) here.text += m[1];
    else if (m[2]) { if (open.length < 2 || local(m[2]) !== here.name) throw broken(); open.pop(); }
    else if (m[3]) {
      const attrs = {};
      for (const [, name, , a, b] of m[4].matchAll(/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) attrs[local(name)] = decode(a ?? b);
      const node = { name: local(m[3]), attrs, text: "", kids: [] };
      here.kids.push(node);
      if (!m[5]) open.push(node);
    } else if (m[6]) here.text += decode(m[6]);
  }
  if (open.length !== 1 || top.kids.length !== 1) throw broken();
  return top.kids[0];
}

export const all = (node, path) => path.split("/").reduce((nodes, name) => nodes.flatMap((n) => n.kids.filter((k) => k.name === name)), node ? [node] : []);
export const text = (node, ...paths) => {
  for (const path of paths) { const found = all(node, path)[0]?.text.trim(); if (found) return found; }
  return "";
};
