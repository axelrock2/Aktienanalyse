"use strict";
/* Tagesueberblick: Was hat sich seit dem vorigen Handelstag geaendert?
   Verglichen wird der letzte Kurs mit den Marken, die am Handelstag davor galten.
   Die heutigen Zonen taugen dafuer nicht: Sie wandern mit dem Kurs mit, und ein
   unterschrittener Stop waere nie zu sehen. */
const TB_TAGE = 7, TB_ZEILEN = 6;
let tbTimer = null, tbAlle = false;

const Termine = {
  daten: null, prom: null,
  load() {
    return this.prom = this.prom || fetch("data/termine.json?v=" + new Date().toISOString().slice(0, 13))
      .then(r => r.ok ? r.json() : null).catch(() => null).then(d => this.daten = d);
  },
  von(sym) { return (this.daten && this.daten.titel && this.daten.titel[sym]) || {}; },
  /** Quartalstermin als Text; ein geschaetzter wird so genannt. */
  zahlen(sym) {
    const { z, g } = this.von(sym);
    return z && tbInTagen(z) >= 0 ? new Date(z + "T12:00").toLocaleDateString("de-DE") + (g ? " (geschätzt)" : "") : null;
  },
};

/** Kalendertage von heute bis zum Datum JJJJ-MM-TT. */
function tbInTagen(datum, jetzt = new Date()) {
  const [j, m, t] = datum.split("-").map(Number);
  return Math.round((Date.UTC(j, m - 1, t) - Date.UTC(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate())) / 864e5);
}

/** Kursereignisse des letzten Handelstags, das wichtigste zuerst. */
function tbKurs(chart, geld) {
  const n = chart.c.length; if (n < 60) return [];
  const vor = { ...chart }; for (const k of ["t", "c", "a", "o", "h", "l", "v"]) if (chart[k]) vor[k] = chart[k].slice(0, -1);
  const g = analyse(vor), z = g.zones, p = chart.c[n - 1], alt = chart.c[n - 2], aus = [];
  if (p < z.stop) aus.push([0, "stop", `unter den Stop gefallen: ${geld(p)}, Stop lag bei ${geld(z.stop)}`]);
  else if (p <= z.entryHigh && alt > z.entryHigh) aus.push([1, "zone", `in die Einstiegszone gekommen: ${geld(p)}, Zone bis ${geld(z.entryHigh)}`]);
  if (z.t1 != null && p >= z.t1) aus.push([2, "auf", `Ziel 1 erreicht: ${geld(z.t1)}`]);
  if (g.s200 != null && (alt > g.s200) !== (p > g.s200)) aus.push([3, p > g.s200 ? "auf" : "ab", `${p > g.s200 ? "über" : "unter"} den Durchschnitt der letzten 200 Tage ${p > g.s200 ? "gestiegen" : "gefallen"}`]);
  if (p > g.hi52) aus.push([4, "auf", "höchster Kurs seit einem Jahr"]);
  if (p < g.lo52) aus.push([4, "ab", "niedrigster Kurs seit einem Jahr"]);
  /* Auffaellig ist ein Tag, der doppelt so weit laeuft wie ueblich (Streuung aus 60 Tagen). */
  const r = []; for (let i = Math.max(1, n - 61); i < n - 1; i++) r.push(Math.log(chart.c[i] / chart.c[i - 1]));
  const m = r.reduce((a, b) => a + b, 0) / r.length, s = Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1)), tag = p / alt - 1;
  if (Math.abs(tag) >= Math.max(0.02, 2 * s)) aus.push([5, tag > 0 ? "auf" : "ab", `ungewöhnlich starker Tag: ${bhProzent(tag)}`]);
  return aus.map(([rang, art, text]) => ({ rang, art, text }));
}

/** Termine der naechsten Tage. */
function tbTermine(t, jetzt) {
  const aus = [], wann = d => { const k = tbInTagen(d, jetzt); return k < 0 || k > TB_TAGE ? null : k === 0 ? "heute" : k === 1 ? "morgen" : `in ${k} Tagen`; };
  const z = t.z && wann(t.z), d = t.d && wann(t.d);
  if (z) aus.push({ rang: tbInTagen(t.z, jetzt) < 2 ? 2 : 6, art: "", text: `Quartalszahlen ${z}${t.g ? ", Termin geschätzt" : ""}` });
  if (d) aus.push({ rang: 7, art: "", text: `Dividendenabschlag ${d}` });
  return aus;
}

function tbTitel() {
  const m = new Map(Favs.list().map(f => [f.s, { ...f }]));
  for (const p of Depot.list()) { if (!m.has(p.sym)) m.set(p.sym, { s: p.sym, n: p.n }); m.get(p.sym).depot = true; }
  return [...m.values()];
}

async function tbZeichne() {
  const box = $("#tagesblick"), titel = tbTitel();
  await Promise.all([Termine.load(), Chancen.load()]);
  const zeilen = [], jetzt = Date.now(); let stand = 0, ohne = 0;
  for (const t of titel) {
    let e = tbTermine(Termine.von(t.s));
    try {
      const chart = (analysisCache.get(t.s) || {}).chart || await loadChart(t.s), zuletzt = chart.t[chart.t.length - 1];
      await fxEnsure(chart.meta.currency || "");
      if (jetzt - zuletzt < 5 * 864e5) { e = e.concat(tbKurs(chart, p => money(p, chart.meta.currency || ""))); stand = Math.max(stand, zuletzt); }
    } catch (err) { ohne++; }
    e.sort((a, b) => a.rang - b.rang);
    if (e.length) zeilen.push({ t, e });
  }
  zeilen.sort((a, b) => a.e[0].rang - b.e[0].rang);
  const neu = ((Chancen.daten || {}).neu || []).filter(x => !titel.some(t => t.s === x.sym));
  box.hidden = !titel.length && !neu.length;
  if (box.hidden) return;
  $("#tb-meta").textContent = stand ? `${new Date(stand).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })}, verglichen mit dem Handelstag davor` : "";
  const zeigen = tbAlle ? zeilen : zeilen.slice(0, TB_ZEILEN);
  $("#tb-liste").innerHTML = zeigen.map(({ t, e }) => `<button class="tb-zeile" data-s="${esc(t.s)}"><b>${esc(bhKurz(t.n))}</b>
      <span>${e.map(x => `<i class="${x.art}">${esc(x.text[0].toUpperCase() + x.text.slice(1))}</i>`).join("")}</span>${t.depot ? "<em>Depot</em>" : ""}</button>`).join("")
    + (zeilen.length > zeigen.length ? `<button class="tb-mehr">${zeilen.length - zeigen.length} weitere anzeigen</button>` : "")
    + (titel.length && !zeilen.length && ohne < titel.length ? `<p>Bei deinen Titeln ist nichts Auffälliges passiert, und in den nächsten ${TB_TAGE} Tagen steht kein bekannter Termin an.</p>` : "")
    + (ohne ? `<p>Für ${ohne === 1 ? "einen Titel" : ohne + " Titel"} fehlen gerade Kurse.</p>` : "")
    + (neu.length ? `<p>Neu in der Einstiegszone, aus dem Chancenraum: ${neu.slice(0, 5).map(x => `<button class="tb-neu" data-s="${esc(x.sym)}" data-n="${esc(x.name)}">${esc(bhKurz(x.name))}</button>`).join(", ")}${neu.length > 5 ? ` und <button class="tb-neu" data-zu="1">${neu.length - 5} weitere</button>` : ""}</p>` : "");
}

/** Erst wenn alle Favoriten da sind; Nachzuegler zeichnen neu. */
function tbBald() {
  clearTimeout(tbTimer);
  if (favStand && !favStand.aus) return;
  tbTimer = setTimeout(() => tbZeichne().catch(e => console.error("Tagesblick", e)), 300);
}

$("#tb-liste").onclick = ev => {
  const b = ev.target.closest("button"); if (!b) return;
  if (b.classList.contains("tb-mehr")) { tbAlle = true; tbZeichne(); return; }
  if (b.dataset.zu) { zeigeAnsicht("chancen"); return; }
  openDetail(tbTitel().find(t => t.s === b.dataset.s) || { s: b.dataset.s, n: b.dataset.n });
};
