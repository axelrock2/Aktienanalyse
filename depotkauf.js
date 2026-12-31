"use strict";
/* Einzelne Kaeufe und Sparplaene je Position.
   Eine Position kann statt eines Durchschnitts eine Liste tragen:
     kaeufe: [{ d: "2026-01-05", x: 2.5, p: 41.2, s: 1 }]
       d = Tag, x = Anteile (negativ: Verkauf), p = Kurs je Anteil in Euro,
       s = vom Sparplan berechnet, nicht aus einer Abrechnung
     plan: { rate, takt, ab, k, bis }   laufender Sparplan; k = naechste Ausfuehrung,
                                        bis = letzter Tag, falls bekannt
   shares, avgEur und since werden daraus abgeleitet und mitgespeichert. So bleibt
   alles gueltig, was nur den Durchschnitt kennt. */

const DP_TAKTE = { 1: "monatlich", 2: "alle zwei Monate", 3: "vierteljährlich", 6: "halbjährlich" };
const dpHeute = () => { const h = new Date(); return new Date(h - h.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const dpZahl = v => { const n = parseFloat(String(v).replace(",", ".")); return isFinite(n) ? n : null; };
const dpDatum = d => new Date(d + "T12:00").toLocaleDateString("de-DE");

/** Bestand, durchschnittlicher Einstand und erster Kauf. Ein Verkauf mindert den
    Einstand zum Durchschnitt. null, wenn mehr verkauft als gekauft wurde oder
    nichts uebrig ist. */
function dpSumme(kaeufe) {
  let x = 0, kosten = 0, since = "";
  /* Am selben Tag zuerst kaufen, dann verkaufen. */
  for (const k of [...kaeufe].sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : b.x - a.x)) {
    if (k.x > 0) { if (x < 1e-9) since = k.d; x += k.x; kosten += k.x * k.p; }
    else { if (-k.x > x + 1e-6) return null; kosten *= x > 0 ? Math.max(0, x + k.x) / x : 0; x = Math.max(0, x + k.x); }
  }
  return x > 1e-9 ? { shares: Math.round(x * 1e6) / 1e6, avgEur: kosten / x, since } : null;
}

/** Tag der k-ten Ausfuehrung. Vom 31. aus gerechnet, nicht vom gekuerzten Februar. */
function dpPlanTag(plan, k) {
  const [j, m, t] = plan.ab.split("-").map(Number), monat = m - 1 + k * plan.takt;
  const letzter = new Date(Date.UTC(j, monat + 1, 0)).getUTCDate();
  return new Date(Date.UTC(j, monat, Math.min(t, letzter))).toISOString().slice(0, 10);
}

/** Kaeufe des Plans ab Ausfuehrung k, zum Schlusskurs des ersten Handelstags ab dem
    Termin. `chart` in Euro. Nur abgeschlossene Tage vor `heute`. */
function dpPlanKaeufe(chart, plan, heute, bis = "") {
  const tage = chart.t.map(t => boersenTag(t, zoneVon(chart))), kaeufe = [];
  let k = plan.k || 0, i = 0, ohne = 0;
  for (; k < 1200; k++) {
    const soll = dpPlanTag(plan, k);
    if (soll >= heute || (bis && soll > bis)) break;
    while (i < tage.length && tage[i] < soll) i++;
    if (i >= tage.length || tage[i] >= heute) break;                       // noch kein Schlusskurs da
    if (Date.parse(tage[i]) - Date.parse(soll) > 10 * 864e5) { ohne++; continue; }   // vor Beginn der Kursreihe
    const p = chart.c[i];
    if (p > 0) kaeufe.push({ d: tage[i], x: Math.round(plan.rate / p * 1e6) / 1e6, p: Math.round(p * 1e4) / 1e4, s: 1 });
  }
  return { kaeufe, k, ohne };
}

/** Jahresrendite, bei der die Einzahlungen den Endwert ergeben (geldgewichtet).
    fluesse: [Zeitpunkt, Betrag], Entnahmen negativ. */
function dpJahresrendite(fluesse, ende, wann) {
  const f = r => fluesse.reduce((s, [t, b]) => s + b * (1 + r) ** ((wann - t) / (365.25 * 864e5)), 0) - ende;
  let a = -0.99, b = 10;
  if (!fluesse.length || !(f(a) * f(b) < 0)) return null;
  for (let i = 0; i < 100; i++) { const m = (a + b) / 2; if (f(a) * f(m) <= 0) b = m; else a = m; }
  return (a + b) / 2;
}

/** Eingelesene Listen pruefen; Unbrauchbares faellt weg. */
function dpKaeufeSauber(p) {
  const tag = d => /^\d{4}-\d\d-\d\d$/.test(d) && isFinite(Date.parse(d));
  const kaeufe = (Array.isArray(p.kaeufe) ? p.kaeufe : []).map(k => k && { d: String(k.d), x: Number(k.x), p: Number(k.p), ...(k.s ? { s: 1 } : {}) })
    .filter(k => k && tag(k.d) && isFinite(k.x) && k.x !== 0 && k.p > 0 && isFinite(k.p));
  const s = kaeufe.length && dpSumme(kaeufe);
  if (!s) return {};
  const q = p.plan, plan = q && Number(q.rate) > 0 && DP_TAKTE[q.takt] && tag(q.ab) && Number.isInteger(q.k) && q.k >= 0
    ? { rate: Number(q.rate), takt: Number(q.takt), ab: q.ab, k: q.k, ...(tag(q.bis) ? { bis: q.bis } : {}) } : undefined;
  return { kaeufe, plan, ...s };
}

/** Kursreihe in Euro, die bis zum Tag `ab` zurueckreicht. */
async function dpEuroReihe(sym, ab) {
  const j = (Date.now() - Date.parse(ab)) / (365 * 864e5), spanne = j > 9 ? "max" : j > 4 ? "10y" : j > 1.8 ? "5y" : "2y";
  return inWaehrung(await loadChart(sym, spanne, false, 2), "EUR", spanne);
}

/** Laufende Sparplaene fortschreiben: faellige Ausfuehrungen als Kauf anhaengen. */
async function dpPlanNachtrag() {
  const heute = dpHeute();
  await Promise.all(Depot.list().filter(p => p.plan && p.kaeufe && dpPlanTag(p.plan, p.plan.k) < heute).map(async p => {
    const { kaeufe, k } = dpPlanKaeufe(await dpEuroReihe(p.sym, dpPlanTag(p.plan, p.plan.k)), p.plan, heute, p.plan.bis);
    const jetzt = Depot.list().find(x => x.id === p.id);                   // waehrenddessen geaendert?
    if (!jetzt || !jetzt.plan || jetzt.plan.k !== p.plan.k) return;
    const vorbei = jetzt.plan.bis && dpPlanTag(jetzt.plan, k) > jetzt.plan.bis;
    if (k === p.plan.k && !vorbei) return;
    const alle = [...jetzt.kaeufe, ...kaeufe];
    Depot.update(p.id, { kaeufe: alle, plan: vorbei ? undefined : { ...jetzt.plan, k }, ...dpSumme(alle) });
  }).map(x => x.catch(() => {})));
}

/* ---------- Formularteil „Einzelne Käufe" ---------- */
/** Baut die Liste in `box`. `titel()` liefert das gewaehlte Symbol, `neu()` laeuft
    nach jeder Aenderung. */
function dpKaufListe(box, start, plan, titel, neu) {
  const st = { kaeufe: start.map(k => ({ ...k })), plan: plan || null };
  const zeile = (k, i) => `<div class="dk-zeile${k.alt ? " alt" : ""}" data-i="${i}"${k.alt ? ` title="Bisheriger Durchschnitt"` : ""}>
      <input type="date" data-f="d" aria-label="Kaufdatum" max="${dpHeute()}" value="${esc(k.d || "")}">
      <input type="number" step="any" data-f="x" aria-label="Anteile" placeholder="Anteile" value="${k.x ?? ""}">
      <input type="number" step="any" min="0" data-f="p" aria-label="Kurs je Anteil in Euro" placeholder="Kurs" value="${k.p ?? ""}">
      <span class="dk-betrag">${dkBetrag(k)}</span><button class="dp-mini" data-weg aria-label="Kauf entfernen">✕</button></div>`;
  const dkBetrag = k => k.x && k.p ? (k.alt ? "bisher " : k.s ? "≈ " : "") + fmtNum(k.x * k.p, "EUR", 2) : "";
  const male = () => {
    box.innerHTML = `<div class="dk-kopf"><span>Datum</span><span>Anteile</span><span>Kurs in EUR</span><span>Betrag</span></div>
      <div class="dk-liste">${st.kaeufe.map(zeile).join("")}</div>
      <div class="dk-knoepfe"><button class="dp-btn" id="dkplus">+ Kauf</button><span>Verkauf: Anteile mit Minus eintragen.</span></div>
      ${st.plan ? `<div class="dk-lauf">Sparplan läuft: ${fmtNum(st.plan.rate, "EUR", 2)} ${DP_TAKTE[st.plan.takt]}, nächste Ausführung ${dpDatum(dpPlanTag(st.plan, st.plan.k))}.
          <button id="dkstopp">Beenden</button></div>`
        : `<details class="dk-plan"><summary>Sparplan eintragen</summary>
        <div class="dk-felder">
          <div><label>Rate in EUR</label><input id="dkrate" type="number" step="any" min="0" placeholder="z. B. 100"></div>
          <div><label>Rhythmus</label><select id="dktakt">${Object.entries(DP_TAKTE).map(([k, t]) => `<option value="${k}">${t}</option>`).join("")}</select></div>
          <div><label>Erste Ausführung</label><input id="dkab" type="date" max="${dpHeute()}"></div>
          <div><label>Letzte Ausführung</label><input id="dkbis" type="date"></div>
        </div>
        <button class="dp-btn" id="dkrechne">Käufe berechnen</button>
        <p id="dknote">Gerechnet wird mit dem Schlusskurs des Ausführungstags, ohne Gebühren. Bleibt die letzte Ausführung leer, läuft der Plan weiter und trägt neue Käufe selbst nach.</p></details>`}`;
    box.querySelector("#dkplus").onclick = () => { st.kaeufe.push({ d: "" }); male(); neu(); const z = box.querySelectorAll(".dk-zeile"); z[z.length - 1].querySelector("input").focus(); };
    const stopp = box.querySelector("#dkstopp"); if (stopp) stopp.onclick = () => { st.plan = null; male(); neu(); };
    const los = box.querySelector("#dkrechne"); if (los) los.onclick = rechne;
  };
  const rechne = async () => {
    const wert = id => box.querySelector(id).value, note = box.querySelector("#dknote"), sym = titel();
    const p = { rate: dpZahl(wert("#dkrate")), takt: Number(wert("#dktakt")), ab: wert("#dkab"), k: 0 }, bis = wert("#dkbis");
    if (!sym) { note.textContent = "Bitte zuerst einen Titel auswählen."; return; }
    if (!(p.rate > 0) || !p.ab) { note.textContent = "Bitte Rate und erste Ausführung eintragen."; return; }
    if (bis && bis < p.ab) { note.textContent = "Die letzte Ausführung liegt vor der ersten."; return; }
    const lade = stand(1); note.textContent = ""; textStand(note, lade, "Kurse werden geladen …");
    try {
      const e = dpPlanKaeufe(await lade.folge(dpEuroReihe(sym, p.ab)), p, dpHeute(), bis);
      if (!box.isConnected || titel() !== sym) return;
      if (!e.kaeufe.length) { note.textContent = e.ohne ? "Für diesen Zeitraum gibt es keine Kurse." : "Bis gestern gab es keine Ausführung."; return; }
      /* Ein zweites Rechnen ersetzt das erste; Eingetipptes bleibt. */
      st.kaeufe = [...st.kaeufe.filter(k => !k.s && (k.d || k.x || k.p)), ...e.kaeufe].sort((a, b) => (a.d || "9") < (b.d || "9") ? -1 : 1);
      st.plan = !bis || dpPlanTag(p, e.k) <= bis ? { ...p, k: e.k, ...(bis ? { bis } : {}) } : null;
      male();
      neu([e.ohne ? `${e.ohne} Ausführungen liegen vor dem Beginn der Kursdaten und fehlen.` : "",
        st.kaeufe.some(k => k.alt) ? "Dein bisheriger Durchschnitt steht noch als eigener Kauf in der Liste. Entferne ihn, wenn der Sparplan ihn ersetzt." : ""].join(" ").trim());
    } catch (err) { note.textContent = "Die Kurse sind gerade nicht erreichbar. Bitte später noch einmal versuchen."; }
  };
  box.addEventListener("input", ev => {
    const z = ev.target.closest(".dk-zeile"); if (!z) return;
    const k = st.kaeufe[z.dataset.i], f = ev.target.dataset.f;
    k[f] = f === "d" ? ev.target.value : dpZahl(ev.target.value); delete k.s;
    z.querySelector(".dk-betrag").textContent = dkBetrag(k); neu();
  });
  /* Datum gesetzt, Kurs leer: den Schlusskurs des Tages vorschlagen. */
  box.addEventListener("change", async ev => {
    const z = ev.target.closest(".dk-zeile"), sym = titel(); if (!z || ev.target.dataset.f !== "d" || !sym) return;
    const k = st.kaeufe[z.dataset.i], d = k.d; if (!d || k.p || d > dpHeute() || d < "1970") return;
    const ch = await dpEuroReihe(sym, d).catch(() => null); if (!ch) return;
    const tage = ch.t.map(t => boersenTag(t, zoneVon(ch))); let i = tage.findIndex(t => t > d); i = (i < 0 ? tage.length : i) - 1;
    if (i < 0 || k.p || k.d !== d || !z.isConnected) return;
    k.p = Math.round(ch.c[i] * 1e4) / 1e4; z.querySelector("[data-f=p]").value = k.p; z.querySelector(".dk-betrag").textContent = dkBetrag(k); neu();
  });
  box.addEventListener("click", ev => {
    if (!ev.target.closest("[data-weg]")) return;
    st.kaeufe.splice(ev.target.closest(".dk-zeile").dataset.i, 1); male(); neu(st.kaeufe.some(k => k.alt) ? undefined : "");
  });
  male();
  return st;
}
/** Vollstaendige Zeilen; `fehler` nennt den ersten Grund, aus dem nicht gespeichert werden kann. */
function dpKaeufePruefe(liste) {
  const z = liste.filter(k => k.d || k.x || k.p);
  if (!z.length) return { fehler: "Bitte mindestens einen Kauf eintragen." };
  if (z.some(k => !k.d || !k.x || !(k.p > 0))) return { fehler: "Jeder Kauf braucht Datum, Anteile und Kurs." };
  if (z.some(k => k.d > dpHeute())) return { fehler: "Ein Datum liegt in der Zukunft." };
  const s = dpSumme(z);
  return s ? { kaeufe: z.map(({ alt, ...k }) => k).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0), ...s } : { fehler: "Es wurden mindestens so viele Anteile verkauft wie gekauft. Lösche die Position, wenn nichts übrig ist." };
}
