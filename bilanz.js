/* Trefferbilanz: zeigt data/bilanz.json. Gerechnet wird alles in
   scripts/build_bilanz.js; dort stehen auch die Regeln. */
"use strict";
const biP = v => v == null ? "–" : Math.round(v * 100) + " %";
const biR = v => v == null ? "–" : (v >= 0.005 ? "+" : v <= -0.005 ? "−" : "±") + Math.abs(v).toFixed(2).replace(".", ",") + " R";
const biD = d => d ? d.split("-").reverse().join(".") : "–";
const BI_ART = { ziel: ["fuer", "Ziel 1 erreicht"], stop: ["gegen", "Stop erreicht"], zeit: ["neutral", "nach 60 Sitzungen beendet"] };

/** Was sich aus dem 95-%-Bereich schliessen laesst: Erst ohne die Null ist es ein Befund. */
function biBefund(g, minWochen) {
  if (!g || !g.bereich || g.wochen < minWochen) return { art: "neutral", text: "Noch zu wenige Pläne für ein Urteil." };
  if (g.bereich[0] > 0) return { art: "fuer", text: "Die Auswahl war besser als eine beliebige andere Aktie der Liste." };
  if (g.bereich[1] < 0) return { art: "gegen", text: "Die Auswahl war schlechter als eine beliebige andere Aktie der Liste." };
  return { art: "neutral", text: "Bisher kein Vorteil nachweisbar: Eine beliebige andere Aktie der Liste hätte ungefähr dasselbe gebracht." };
}

/** Ein Satz fuer den Chancenraum: Hat eine hohe Punktzahl bisher etwas bedeutet? */
let biDaten = null;
function biPunkteSatz(b = biDaten) {
  const p = b && b.chancen.punkte;
  if (!p || !p.bereich) return "";
  const [art, text] = p.wochen < b.regeln.minWochen ? ["neutral", "Ob eine hohe Punktzahl etwas bedeutet, lässt sich noch nicht sagen."]
    : p.bereich[0] > 0 ? ["fuer", `Titel ab 80 Punkten liefen bisher besser als die übrigen.`]
    : p.bereich[1] < 0 ? ["gegen", `Titel ab 80 Punkten liefen bisher schlechter als die übrigen.`]
    : ["neutral", `Die Punktzahl sagt bisher nichts Nachweisbares: Titel ab 80 Punkten liefen nicht erkennbar besser als die übrigen.`];
  return `<p class="bi-hinweis"><i class="rd-${art}">${{ fuer: "▲", gegen: "▼", neutral: "●" }[art]}</i> ${text} <button data-zurbilanz>Zur Trefferbilanz</button></p>`;
}

function biUrteile(u) {
  if (!u || !u.wochen) return "";
  const ab = n => biD(new Date(Date.parse(u.von) + n * 864e5).toISOString().slice(0, 10));
  const kopf = `<h3 class="bi-h">Einzelurteile im Rundum-Blick</h3>`;
  const da = u.methoden.filter(m => m.monat);
  if (!da.length) return `${kopf}<p class="cp-fuss">Seit ${biD(u.von)} wird jede Woche mitgeschrieben, was die ${u.methoden.length} Methoden zu jeder Aktie der Liste sagen.
    Erste Zahlen gibt es ab etwa ${ab(34)}. Ein Urteil je Methode braucht mindestens acht getrennte Zeiträume von je vier Wochen, also frühestens ab ${ab(230)}.</p>`;
  const wort = { "zu frueh": "noch zu früh", trennt: "trennt gute von schlechten", verkehrt: "lag verkehrt herum", "nicht belegt": "nichts nachweisbar" };
  const zelle = h => !h ? `<td class="r">–</td>` : `<td class="r">${h.spanne > 0 ? "+" : ""}${(h.spanne * 100).toFixed(1).replace(".", ",")} %</td>`;
  return `${kopf}<div class="rd-tw"><table class="rd-t"><thead><tr><th>Methode</th><th class="r">nach 4 Wochen</th><th class="r">nach 12 Wochen</th><th>Befund</th></tr></thead><tbody>
    ${[...da].sort((a, b) => b.monat.spanne - a.monat.spanne).map(m => `<tr><td>${esc(m.name)}</td>${zelle(m.monat)}${zelle(m.quartal)}<td>${wort[m.monat.urteil]} (${m.monat.frei} getrennte${m.monat.frei === 1 ? "r Zeitraum" : " Zeiträume"})</td></tr>`).join("")}
  </tbody></table></div><p class="cp-fuss">Rendite der Aktien mit ▲ minus Rendite der Aktien mit ▼. Weil viele Methoden zugleich geprüft werden, gilt eine erst als belegt, wenn der Unterschied sehr deutlich ist (t über 3).</p>`;
}

/** Der wahrscheinliche Bereich als Balken, der Strich in der Mitte ist die Null. */
function biSpanne(g) {
  const w = Math.max(...g.bereich.map(Math.abs)) * 1.15 || 1, x = v => (50 + v / w * 50).toFixed(1);
  return `<span class="bi-spanne" aria-hidden="true"><u style="left:${x(g.bereich[0])}%;width:${(x(g.bereich[1]) - x(g.bereich[0])).toFixed(1)}%"></u><i style="left:${x(g.vorteil)}%"></i></span>`;
}

function bilanzHtml(b) {
  const c = b.chancen, g = c.alle, min = b.regeln.minWochen;
  if (!g) return `<p class="ch-leer">Noch kein Plan wurde ausgelöst.</p>${biUrteile(b.urteile)}`;
  const f = biBefund(g, min), zeichen = { fuer: "▲", gegen: "▼", neutral: "●" };
  const k = (n, w, z) => `<div class="k"><span>${n}</span><b>${w}</b><small>${z}</small></div>`;
  const bew = x => !x || !x.bereich ? "–" : `${biR(x.vorteil)} (${biR(x.bereich[0])} bis ${biR(x.bereich[1])}, ${x.n} Pläne)`;
  return `<p class="bi-fazit"><i class="rd-${f.art}">${zeichen[f.art]}</i> ${f.text}</p>
  <div class="kv bi-kv">
    ${k("Ziel 1 zuerst erreicht", biP(g.ziel), `andere Aktien: ${biP(g.zielVergleich)}`)}
    ${k("Stop zuerst erreicht", biP(g.stop), `${g.n - g.offen} beendete Pläne`)}
    ${k("Ergebnis je Plan", biR(g.r), `andere Aktien: ${biR(g.rVergleich)}`)}
    ${k("Vorteil der Auswahl", biR(g.vorteil), g.bereich ? biSpanne(g) + `wahrscheinlich ${biR(g.bereich[0])} bis ${biR(g.bereich[1])}` : "")}
  </div>
  <p class="cp-fuss">1 R ist das geplante Risiko: der Abstand von der Einstiegszone zum Stop. +1 R heißt, der Plan hat so viel gebracht, wie er höchstens kosten sollte.
    Vorteil bei hoher Bewertung (ab 80 Punkten): ${bew(c.hoch)}. Darunter: ${bew(c.niedrig)}.${c.punkte && c.punkte.bereich ? ` Unterschied: ${biR(c.punkte.wert)} (${biR(c.punkte.bereich[0])} bis ${biR(c.punkte.bereich[1])}).` : ""}</p>
  ${c.letzte.length ? `<details class="bi-mehr"><summary>Zuletzt beendete Pläne</summary><div class="rd-tw"><table class="rd-t"><thead><tr><th>Aktie</th><th>Einstieg</th><th>Ende</th><th>Ausgang</th><th class="r">Ergebnis</th></tr></thead><tbody>
    ${c.letzte.map(z => `<tr><td><button class="rd-open" data-bi="${esc(z.s)}"><b>${esc(z.s)}</b></button></td><td>${biD(z.auf)}</td><td>${biD(z.ab)}</td><td class="rd-${BI_ART[z.art][0]}">${BI_ART[z.art][1]}</td><td class="r">${biR(z.r)}</td></tr>`).join("")}
  </tbody></table></div></details>` : ""}
  <details class="bi-mehr"><summary>So wird gemessen</summary><p class="cp-fuss">Jeder Plan aus dem Chancenraum seit ${biD(c.von)} wird so nachgespielt, wie er damals auf der Seite stand.
    Gekauft wird erst in einer Sitzung nach der Veröffentlichung und nur, wenn der Kurs innerhalb von ${b.regeln.warten} Sitzungen in die Einstiegszone kommt; ${c.verfallen} Pläne verfielen so.
    Erreicht der Kurs Stop und Ziel am selben Tag, zählt der Stop. Nach ${b.regeln.halten} Sitzungen ist Schluss, noch laufende Pläne (${g.offen}) zählen mit dem aktuellen Kurs.
    Je Aktie läuft nur ein Plan zur Zeit. Verglichen wird mit allen anderen Aktien der Liste, am selben Tag gekauft und mit gleich weiten Marken, gemessen an ihrer üblichen Tagesspanne.
    Gebühren und Steuern fehlen, das wahre Ergebnis liegt also etwas tiefer.</p></details>
  ${biUrteile(b.urteile)}
  <p class="cp-fuss">Rückblick, keine Prognose und keine Anlageberatung.</p>`;
}

async function initBilanz() {
  const box = $("#bilanzbody"), meta = $("#bilanzmeta");
  if (!box) return;
  try {
    const r = await fetch("data/bilanz.json?v=" + Date.now());
    if (!r.ok) throw new Error("HTTP " + r.status);
    const b = await r.json();
    biDaten = b;
    if (Chancen.daten) renderChancen();        // der Chancenraum steht oft schon
    meta.textContent = `${b.chancen.plaene} Pläne seit ${biD(b.chancen.von)} · Stand ${biD(b.stand)}`;
    box.innerHTML = bilanzHtml(b);
    box.querySelectorAll("[data-bi]").forEach(k => { k.onclick = () => openDetail({ s: k.dataset.bi, n: k.dataset.bi }); });
  } catch (e) {
    meta.textContent = "nicht verfügbar";
    box.innerHTML = `<p class="ch-leer">Die Bilanz ließ sich nicht laden. Sie entsteht werktags über die Aktion „Trefferbilanz aktualisieren“.</p>`;
  }
}
initBilanz();
