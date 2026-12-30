"use strict";
/* Sicherung mit Erinnerung. Depot, Favoriten und Kursmarken liegen nur auf diesem
   Geraet. Nach 30 Tagen ohne Sicherung erscheint ein Hinweis - aber nur, wenn sich
   seither etwas geaendert hat.
   Gemerkt wird in ak.sicherung: { am, abdruck, erst, spaeter }. */
const SI_KEY = "ak.sicherung", SI_TAG = 864e5, SI_FRIST = 30;
let siTimer = null;

const siLies = () => { try { return JSON.parse(localStorage.getItem(SI_KEY)) || {}; } catch (e) { return {}; } };
const siSchreibe = s => { try { localStorage.setItem(SI_KEY, JSON.stringify(s)); } catch (e) {} };

/** Kurzzeichen des Inhalts, unabhaengig von der Reihenfolge. Vom Sparplan berechnete
    Kaeufe zaehlen nicht: Sie lassen sich jederzeit neu rechnen. */
function siAbdruck({ positions = [], favoriten = [], marken = {}, gewichte = null }) {
  const pos = positions.map(p => { const e = p.kaeufe && p.kaeufe.filter(k => !k.s).map(k => [k.d, k.x, k.p]);
    return JSON.stringify([p.sym, e || [p.shares, p.avgEur ?? p.avg ?? null, p.since || ""], p.plan ? [p.plan.rate, p.plan.takt, p.plan.ab, p.plan.bis || ""] : 0]); }).sort();
  const mk = Object.entries(marken).map(([s, l]) => s + JSON.stringify(l.map(m => [m.art, m.p || 0, !!m.auf]).sort())).sort();
  const text = JSON.stringify([pos, favoriten.map(f => f.s).sort(), mk, gewichte ? Object.entries(gewichte).sort() : 0]);
  let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36) + "." + text.length;
}
const siGewichte = () => { try { return JSON.parse(localStorage.getItem(CP_GEW_SPEICHER)); } catch (e) { return null; } };
const siInhalt = () => ({ positions: Depot.list(), favoriten: Favs.list(), marken: Marken.alle(), gewichte: siGewichte() });

/** Reine Entscheidung: Ist die Erinnerung faellig? */
function siLage(s, abdruck, leer, jetzt) {
  const geaendert = s.abdruck !== abdruck, tage = Math.floor((jetzt - (s.am || s.erst || jetzt)) / SI_TAG);
  return { geaendert, tage, faellig: !leer && geaendert && tage >= SI_FRIST && jetzt >= (s.spaeter || 0) };
}

/** Nach dem Speichern oder Einlesen einer Datei: Ihr Inhalt gilt als gesichert. */
function siMerke(inhalt, am = Date.now()) {
  siSchreibe({ ...siLies(), am, abdruck: siAbdruck(inhalt), spaeter: 0 }); siZeige();
  /* Den Browser bitten, die Daten nicht von selbst aufzuraeumen. */
  try { navigator.storage.persist().catch(() => {}); } catch (e) {}
}

function siZeige() {
  const inhalt = siInhalt(), leer = !inhalt.positions.length && !inhalt.favoriten.length, s = siLies();
  if (!leer && !s.erst) { s.erst = Date.now(); siSchreibe(s); }
  const l = siLage(s, siAbdruck(inhalt), leer, Date.now()), box = $("#si-hinweis");
  const stand = leer ? "" : s.am ? `Zuletzt am ${new Date(s.am).toLocaleDateString("de-DE")}${l.geaendert ? ", seither geändert" : ""}` : "Noch nie gesichert";
  document.querySelectorAll(".si-stand").forEach(e => { e.textContent = stand; });
  box.hidden = !l.faellig;
  if (!l.faellig) return;
  box.innerHTML = `<p><b>${s.am ? `Deine letzte Sicherung ist ${l.tage} Tage alt.` : "Dein Depot und deine Favoriten sind noch nie gesichert."}</b>
      ${s.am ? "Seither hat sich etwas geändert." : ""} Alles liegt nur auf diesem Gerät und ist weg, wenn die Browserdaten gelöscht werden.</p>
    <button class="dp-btn primary" id="si-jetzt">Jetzt sichern</button><button class="dp-btn" id="si-spaeter">In einer Woche erinnern</button>`;
  $("#si-jetzt").onclick = dpExport;
  $("#si-spaeter").onclick = () => { siSchreibe({ ...siLies(), spaeter: Date.now() + 7 * SI_TAG }); siZeige(); };
}
/** Nach Aenderungen, gebuendelt. */
function siBald() { clearTimeout(siTimer); siTimer = setTimeout(siZeige, 200); }
document.addEventListener("visibilitychange", () => { if (!document.hidden) siBald(); });
