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

/** Ein Satz fuer den Chancenraum: Was heisst die Zahl links, und stimmt sie bisher? */
let biDaten = null, biStudie = null;
const BI_EICH = { "passt": ["fuer", "Bisher trafen die Pläne so oft wie angegeben."], "zu hoch": ["gegen", "Zuletzt trafen die Pläne seltener als angegeben."],
  "zu niedrig": ["neutral", "Zuletzt trafen die Pläne öfter als angegeben."] };
function biTrefferSatz(b = biDaten) {
  const e = b && b.chancen.eichung && BI_EICH[b.chancen.eichung.urteil];
  return `<p class="bi-hinweis"><b>Trefferchance:</b> So oft kam in ähnlichen Fällen das Ziel vor dem Stop. Eine hohe Zahl heißt meist nahes Ziel und kleiner Gewinn, nicht besseres Geschäft.
    ${e ? `<i class="rd-${e[0]}">${{ fuer: "▲", gegen: "▼", neutral: "●" }[e[0]]}</i> ${e[1]}` : ""} <button data-zurbilanz>Zur Trefferbilanz</button></p>`;
}

/** Laufende Kontrolle: Vorhersage gegen Wirklichkeit, seit die Plaene mitgeschrieben werden. */
function biEichung(b) {
  const e = b.chancen.eichung; if (!e) return "";
  const ab = new Date(Date.parse(b.chancen.von) + (b.regeln.minBloecke * 28 + b.regeln.halten * 7 / 5) * 864e5).toISOString().slice(0, 10), u = BI_EICH[e.urteil], kopf = `<h3 class="bi-h">Stimmt die Trefferchance?</h3>`;
  const satz = u ? `<p class="bi-fazit"><i class="rd-${u[0]}">${{ fuer: "▲", gegen: "▼", neutral: "●" }[u[0]]}</i> ${u[1]}</p>`
    : `<p class="cp-fuss">Jeder Plan wird 60 Handelstage verfolgt. Für ein Urteil braucht es ein halbes Jahr an Käufen, also etwa bis ${biD(ab)}. ${e.n ? "Bis dahin ein Zwischenstand:" : "Noch ist kein Plan alt genug."}</p>`;
  if (!e.n) return kopf + satz;
  return `${kopf}${satz}<div class="rd-tw"><table class="rd-t"><thead><tr><th>Angegebene Chance</th><th class="r">Pläne</th><th class="r">Angegeben</th><th class="r">Eingetroffen</th></tr></thead><tbody>
    ${e.baender.filter(x => x.n).map(x => `<tr><td>${x.von ? x.bis < 1 ? `${biP(x.von)} bis ${biP(x.bis)}` : `ab ${biP(x.von)}` : `unter ${biP(x.bis)}`}</td><td class="r">${x.n}</td><td class="r">${biP(x.soll)}</td><td class="r">${biP(x.ist)}</td></tr>`).join("")}
    <tr><td><b>Alle</b></td><td class="r"><b>${e.n}</b></td><td class="r"><b>${biP(e.soll)}</b></td><td class="r"><b>${biP(e.ist)}</b></td></tr></tbody></table></div>`;
}

/** Rueckrechnung aus scripts/punkte_befund.js: Was war eine hohe Punktzahl wert? */
function biPunkteStudie(s = biStudie) {
  if (!s) return "";
  const n = x => x.toLocaleString("de-DE"), a = s.ab90.bereich, h = s.baender.at(-1), m = s.baender[1];
  const art = a[0] > 0 ? "fuer" : a[1] < 0 ? "gegen" : "neutral";
  return `<h3 class="bi-h">Was waren 90 Punkte wert?</h3>
  <p class="bi-fazit"><i class="rd-${art}">${{ fuer: "▲", gegen: "▼", neutral: "●" }[art]}</i> ${art === "fuer" ? "Pläne ab 90 Punkten liefen besser als die übrigen." : art === "gegen" ? "Pläne ab 90 Punkten liefen schlechter als die übrigen." : "Kein nachweisbarer Vorteil."} Ab 90 Punkten kam das Ziel in ${biP(h.ziel)} der Fälle vor dem Stop, bei 50 bis 59 Punkten in ${biP(m.ziel)}.</p>
  <div class="rd-tw"><table class="rd-t"><thead><tr><th>Punkte</th><th class="r">Pläne</th><th class="r">Ziel zuerst</th><th class="r">andere Aktien</th><th class="r">Vorteil je Plan</th></tr></thead><tbody>
    ${[...s.baender].reverse().map(b => `<tr><td>${b.a ? `${b.a} bis ${b.b - 1 > 99 ? 100 : b.b - 1}` : `unter ${b.b}`}</td><td class="r">${n(b.n)}</td><td class="r">${biP(b.ziel)}</td><td class="r">${biP(b.vziel)}</td><td class="r">${biR(b.vorteil)}</td></tr>`).join("")}</tbody></table></div>
  <details class="bi-mehr"><summary>So wurde das gerechnet</summary><p class="cp-fuss">${n(s.plaene)} Pläne seit ${s.von}: Für jede Woche wurden Zonen und Punkte so ausgerechnet, wie sie damals dagestanden hätten, und jeder Plan nachgespielt.
    Dabei sind ${s.titel.liste} Titel der Liste und ${s.titel.fremde} zufällig gezogene andere Firmen. Andere Aktien heißt: am selben Tag gekauft, mit gleich weiten Marken.
    Unterschied ab 90 Punkten zu den übrigen: ${biR(s.ab90.wert)}, wahrscheinlich ${biR(a[0])} bis ${biR(a[1])}. Ab 80 Punkten: ${biR(s.ab80.wert)}, ${biR(s.ab80.bereich[0])} bis ${biR(s.ab80.bereich[1])}.
    Eine neu gelernte Punktzahl aus acht Merkmalen hielt der Prüfung an fremden Firmen nicht stand und wurde deshalb nicht übernommen.
    Alle Firmen gibt es heute noch, Pleiten fehlen. Die Quoten sind dadurch etwas zu schön. Stand ${biD(s.stand)}.</p></details>`;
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
  return `<p class="bi-fazit"><i class="rd-${f.art}">${zeichen[f.art]}</i> ${f.text}</p>
  <div class="kv bi-kv">
    ${k("Ziel 1 zuerst erreicht", biP(g.ziel), `andere Aktien: ${biP(g.zielVergleich)}`)}
    ${k("Stop zuerst erreicht", biP(g.stop), `${g.n - g.offen} beendete Pläne`)}
    ${k("Ergebnis je Plan", biR(g.r), `andere Aktien: ${biR(g.rVergleich)}`)}
    ${k("Vorteil der Auswahl", biR(g.vorteil), g.bereich ? biSpanne(g) + `wahrscheinlich ${biR(g.bereich[0])} bis ${biR(g.bereich[1])}` : "")}
  </div>
  <p class="cp-fuss">1 R ist das geplante Risiko: der Abstand von der Einstiegszone zum Stop. +1 R heißt, der Plan hat so viel gebracht, wie er höchstens kosten sollte.</p>
  ${c.letzte.length ? `<details class="bi-mehr"><summary>Zuletzt beendete Pläne</summary><div class="rd-tw"><table class="rd-t"><thead><tr><th>Aktie</th><th>Einstieg</th><th>Ende</th><th>Ausgang</th><th class="r">Ergebnis</th></tr></thead><tbody>
    ${c.letzte.map(z => `<tr><td><button class="rd-open" data-bi="${esc(z.s)}"><b>${esc(z.s)}</b></button></td><td>${biD(z.auf)}</td><td>${biD(z.ab)}</td><td class="rd-${BI_ART[z.art][0]}">${BI_ART[z.art][1]}</td><td class="r">${biR(z.r)}</td></tr>`).join("")}
  </tbody></table></div></details>` : ""}
  <details class="bi-mehr"><summary>So wird gemessen</summary><p class="cp-fuss">Jeder Plan aus dem Chancenraum seit ${biD(c.von)} wird so nachgespielt, wie er damals auf der Seite stand.
    Gekauft wird erst in einer Sitzung nach der Veröffentlichung und nur, wenn der Kurs innerhalb von ${b.regeln.warten} Sitzungen in die Einstiegszone kommt; ${c.verfallen} Pläne verfielen so.
    Erreicht der Kurs Stop und Ziel am selben Tag, zählt der Stop. Nach ${b.regeln.halten} Sitzungen ist Schluss, noch laufende Pläne (${g.offen}) zählen mit dem aktuellen Kurs.
    Je Aktie läuft nur ein Plan zur Zeit. Verglichen wird mit allen anderen Aktien der Liste, am selben Tag gekauft und mit gleich weiten Marken, gemessen an ihrer üblichen Tagesspanne.
    Gebühren und Steuern fehlen, das wahre Ergebnis liegt also etwas tiefer.</p></details>
  ${biEichung(b)}
  ${biPunkteStudie()}
  ${biUrteile(b.urteile)}
  <p class="cp-fuss">Rückblick, keine Prognose und keine Anlageberatung.</p>`;
}

async function initBilanz() {
  const box = $("#bilanzbody"), meta = $("#bilanzmeta");
  if (!box) return;
  try {
    const [r, st] = await Promise.all([fetch("data/bilanz.json?v=" + Date.now()), fetch("data/punkte_studie.json?v=2").then(x => x.ok ? x.json() : null).catch(() => null)]);
    biStudie = st;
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
