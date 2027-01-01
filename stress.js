"use strict";
/* Stresstest: Was haette das heutige Depot in frueheren Einbruechen verloren?

   Genommen werden die heutigen Anteile am Depot, gekauft am Tag vor dem Einbruch und
   dann liegen gelassen. Dividenden und Wechselkurse sind enthalten. Fuer Titel, die es
   damals noch nicht gab, steht der Welt-Index. Alles rechnet im Browser. */
const ST_PHASEN = [
  { id: "2008", name: "Finanzkrise", von: "2008-09-12", bis: "2009-03-09", was: "Lehman-Pleite bis Börsentief" },
  { id: "2020", name: "Corona-Crash", von: "2020-02-19", bis: "2020-03-23", was: "fünf Wochen im Frühjahr 2020" },
  { id: "2022", name: "Zinsjahr 2022", von: "2021-12-31", bis: "2022-12-30", was: "Inflation und steigende Zinsen" },
  { id: "2025", name: "Zollschock", von: "2025-02-19", bis: "2025-04-08", was: "US-Zölle im Frühjahr 2025" },
];
const ST_SPANNE = "ab2008", ST_LUECKE = 0.5;      // fehlt mehr als die Haelfte, gibt es keine Zahl
const Stress = { erg: null, stand: null, fehler: false };

/** Kurse nach Boersentag, Renditen samt Ausschuettungen. */
const stReihe = chart => { const z = zoneVon(chart), k = chart.a || chart.c; return { tage: chart.t.map(t => boersenTag(t, z)), k }; };
/** Laeuft vorwaerts durch die Tage und nennt den letzten bekannten Kurs, geteilt durch den am Tag `von`.
    null, wenn es den Titel damals noch nicht gab. */
function stLauf(reihe, von) {
  if (!reihe) return null;
  const { tage, k } = reihe; let i = -1;
  while (i + 1 < tage.length && tage[i + 1] <= von) i++;
  if (i < 0 || !(k[i] > 0) || Date.parse(von) - Date.parse(tage[i]) > 10 * 864e5) return null;
  const start = k[i];
  return tag => { while (i + 1 < tage.length && tage[i + 1] <= tag) i++; return k[i] / start; };
}
/** Eine Phase. pos: [{sym, n, value, reihe}], welt: Reihe des Welt-Index. null, wenn der Index fehlt. */
function stPhase(pos, welt, { von, bis }) {
  const summe = pos.reduce((s, p) => s + p.value, 0), index = stLauf(welt, von);
  if (!index || !(summe > 0)) return null;
  const P = pos.map(p => ({ p, lauf: stLauf(p.reihe, von) })), fehlt = P.filter(x => !x.lauf);
  const aus = { fehlt: fehlt.map(x => x.p.n), anteilFehlt: fehlt.reduce((s, x) => s + x.p.value, 0) / summe, tief: 0, tiefTag: von, welt: 0, weltTag: von, erholt: null, weltErholt: null, beitrag: [] };
  for (const tag of welt.tage) {
    if (tag <= von) continue;
    const w = index(tag), B = P.map(({ p, lauf }) => p.value * ((lauf ? lauf(tag) : w) - 1)), d = B.reduce((s, x) => s + x, 0) / summe;
    if (tag <= bis) {
      if (d < aus.tief) { aus.tief = d; aus.tiefTag = tag; aus.erholt = null; aus.beitrag = P.map(({ p, lauf }, i) => ({ n: p.n, v: B[i], r: B[i] / p.value, geschaetzt: !lauf })); }
      if (w - 1 < aus.welt) { aus.welt = w - 1; aus.weltTag = tag; aus.weltErholt = null; }
    }
    if (d >= 0 && tag > aus.tiefTag && !aus.erholt) aus.erholt = tag;
    if (w >= 1 && tag > aus.weltTag && !aus.weltErholt) aus.weltErholt = tag;
    if (tag > bis && aus.erholt && aus.weltErholt) break;
  }
  aus.beitrag.sort((a, b) => a.v - b.v);
  return aus;
}

async function stRechne(rows, st) {
  const da = brZusammen(rows), cur = depotCur(), lade = async sym => stReihe(await inWaehrung(await loadChart(sym, ST_SPANNE, false, 2), cur, ST_SPANNE));
  const welt = await st.folge(lade("ACWI")), offen = [...da], pos = [], weg = [];
  await Promise.all([1, 2, 3].map(async () => {
    while (offen.length) {
      const r = offen.shift(), reihe = await st.folge(lade(r.sym)).catch(() => null);
      if (!reihe) weg.push(r.n);                       // kein Abruf ist nicht dasselbe wie "gab es noch nicht"
      pos.push({ sym: r.sym, n: r.n, value: r.value, reihe });
    }
  }));
  const summe = pos.reduce((s, p) => s + p.value, 0);
  return { zeit: Date.now(), waehrung: cur, abdruck: brAbdruck(), summe, weg, phasen: ST_PHASEN.map(ph => ({ ph, e: stPhase(pos, welt, ph) })) };
}

/** "5 Monate" zwischen zwei Tagen; unter zwei Monaten in Wochen. */
function stDauer(von, bis) {
  const t = (Date.parse(bis) - Date.parse(von)) / 864e5, m = Math.round(t / 30.44);
  return t < 60 ? `${Math.max(1, Math.round(t / 7))} Wochen` : m < 24 ? `${m} Monate` : `${(t / 365.25).toLocaleString("de-DE", { maximumFractionDigits: 1 })} Jahre`;
}
const stP = v => (v < -0.0005 ? "−" : "") + (Math.abs(v) * 100).toLocaleString("de-DE", { maximumFractionDigits: 0 }) + "\u00a0%";
function stHtml(e) {
  const gut = e.phasen.filter(x => x.e && x.e.anteilFehlt <= ST_LUECKE), geld = v => (v < 0 ? "−" : "") + dpMoney(Math.abs(v), 0);
  if (!gut.length) return `<p class="cp-note">Die meisten deiner Titel sind für diesen Test zu jung.</p>`;
  const h = gut.reduce((a, b) => b.e.tief < a.e.tief ? b : a), d = h.e.tief - h.e.welt;
  const zeilen = e.phasen.map(({ ph, e: x }) => {
    const kopf = `<td><b>${ph.name}</b><small>${ph.was}</small></td>`;
    if (!x || x.anteilFehlt > ST_LUECKE) return `<tr>${kopf}<td colspan="4">${x ? `${stP(x.anteilFehlt)} deines Depots gab es damals noch nicht.` : "Keine Daten."}</td></tr>`;
    return `<tr>${kopf}<td class="r"><b class="neg">${geld(x.tief * e.summe)}</b></td><td class="r">${stP(x.tief)}</td><td class="r">${stP(x.welt)}</td><td class="r">${x.erholt ? stDauer(ph.von, x.erholt) : "noch nicht"}</td></tr>`;
  }).join("");
  const mehr = gut.map(({ ph, e: x }) => `<p><b>${ph.name}:</b> ${x.beitrag.filter(b => b.v < 0 && !b.geschaetzt).slice(0, 3).map(b => `${esc(b.n)} ${geld(b.v)} (${stP(b.r)})`).join(", ") || "kein Titel im Minus"}.${
    x.fehlt.length ? ` Noch nicht an der Börse oder ohne Daten: ${esc(x.fehlt.slice(0, 6).join(", "))}${x.fehlt.length > 6 ? ` und ${x.fehlt.length - 6} weitere` : ""} (${stP(x.anteilFehlt)} des Depots).` : ""}</p>`).join("");
  return `<p class="br-gruss">Am härtesten hätte es dein heutiges Depot ${h.ph.id === "2022" ? "im Zinsjahr 2022" : `${{ "2008": "in der Finanzkrise", "2020": "im Corona-Crash", "2025": "im Zollschock" }[h.ph.id]}`} getroffen: am Tiefpunkt <b class="neg">${geld(h.e.tief * e.summe)}</b> (${stP(h.e.tief)}). Der Welt-Index verlor ${stP(Math.abs(h.e.welt))}, ${Math.abs(d) < 0.03 ? "also etwa gleich viel" : d < 0 ? "also weniger" : "also mehr"}.</p>
    ${e.weg.length ? `<div class="notice">Keine alten Kurse abrufbar für ${esc(e.weg.join(", "))}. Dafür steht der Welt-Index.</div>` : ""}
    <div class="rd-tw"><table class="rd-t st-t"><thead><tr><th>Einbruch</th><th class="r">Tiefpunkt</th><th class="r">Depot</th><th class="r">Index</th><th class="r">Erholt</th></tr></thead><tbody>${zeilen}</tbody></table></div>
    <details class="br-regeln"><summary>Was am meisten verloren hätte</summary>${mehr}</details>
    <p class="cp-note">Gerechnet mit deinen heutigen Anteilen, samt Dividenden und Wechselkursen. Für Titel, die es noch nicht gab, steht der Welt-Index. Deine Aktien haben diese Krisen überlebt, sonst wären sie nicht im Depot. Die nächste kann anders und schlimmer verlaufen.</p>`;
}
function stStarte(rows) {
  if (Stress.stand) return Stress.lauf;
  Stress.stand = stand(brZusammen(rows).length + 1); Stress.fehler = false; stZeichne(rows);
  return (Stress.lauf = (async () => {
    try { Stress.erg = await stRechne(rows, Stress.stand); } catch (x) { console.error(x); Stress.fehler = true; }
    Stress.stand = null; stZeichne(DepotUI.rows);
  })());
}
function stZeichne(rows) {
  const box = $("#stress"); if (!box) return;
  const e = Stress.erg && Stress.erg.waehrung === depotCur() ? Stress.erg : null;
  box.innerHTML = `<div class="dp-panel br"><div class="br-kopf"><div><h4>Stresstest</h4><small>Dein heutiges Depot in vier früheren Einbrüchen</small></div>
    <button class="dp-btn${e ? "" : " primary"}" id="stlos"${Stress.stand ? " disabled" : ""}>${e ? "Neu rechnen" : "Durchspielen"}</button></div>
    <div class="br-in">${Stress.fehler ? `<div class="notice">Die alten Kurse waren nicht abrufbar. Versuche es gleich noch einmal.</div>` : ""}${e && e.abdruck !== brAbdruck() ? `<div class="notice">Dein Depot hat sich seitdem geändert. Rechne neu, damit das Ergebnis stimmt.</div>` : ""}${e ? stHtml(e)
      : `<p class="br-gruss">Wie viel Euro hättest du zwischenzeitlich verloren, und wie lange hätte die Erholung gedauert?</p>`}</div></div>`;
  if (Stress.stand) zeigeStand(box.querySelector(".br-in"), Stress.stand, "Lade alte Kurse");
  $("#stlos").onclick = () => stStarte(rows);
}
