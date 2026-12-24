// Fichero inventado, con fechas a partir del día en que se abre para que no salgan vencidas.
const plus = (today, days) => new Date(Date.parse(today) + days * 864e5).toISOString().slice(2, 10).replace(/-/g, "");
const line = (s) => s.padEnd(80), zeros = (n, size) => String(n).padStart(size, "0"), sender = "9912346";
const pay = (code, to, ref, ore, date, note = "") => line(`${code}${zeros(to, 10)}${ref.padEnd(25)}${zeros(ore, 12)}${date}     ${note}`);

export function exampleLb(today) {
  const [soon, later] = [plus(today, 6), plus(today, 12)];
  return [
    line(`11${zeros(sender, 10)}${plus(today, 0)}LEVERANTÖRSBETALNINGAR${" ".repeat(19)}SEK`),
    pay("14", 9990003, "120120266", 785000, soon, "EXEMPEL EL AB"),
    pay("14", 9991001, "2041", 260050, soon, "PÅHITTAT PAPPER"),
    pay("16", 9991001, "K-118", 40000, later, "PÅHITTAT PAPPER"),
    pay("54", 1234566, "204172", 39500, later, "TESTFÖRENINGEN"),
    pay("14", 99900102, "HYRA KV 1", 1840000, later, "PROVHYRA KB"),
    line(`29${zeros(sender, 10)}${zeros(5, 8)}${zeros(785000 + 260050 - 40000 + 39500 + 1840000, 12)}`),
  ].join("\r\n") + "\r\n";
}
export const exampleCompany = { name: "Exempelbolaget AB", org: "556677-8899", iban: "SE93 5000 0000 0000 0123 4567", signer: "1234567890" };
