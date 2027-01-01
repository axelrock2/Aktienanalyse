"use strict";
/* Was von Chance und Risiko nach Gebuehren, Kursspanne und Steuer bleibt.

   Die Angaben macht der Nutzer, sie liegen nur in seinem Browser (ak.kosten). Die
   Vorgaben sind Annahmen: 1 EUR je Order wie bei den guenstigen Apps, 0,2 % Spanne wie bei
   grossen Aktien zur Haupthandelszeit, Abgeltungsteuer samt Solidaritaetszuschlag.
   Verluste mindern hier keine Steuer. Auslaendische Boersensteuern fehlen. */
const KO_KEY = "ak.kosten", KO_VORGABE = { betrag: 1000, gebuehr: 1, spanne: 0.002, steuer: 0.26375 };
const KO_STEUER = [[0, "keine (Freibetrag)"], [0.26375, "26,375 % (ohne Kirchensteuer)"], [0.27819, "27,82 % (Kirchensteuer 8 %)"], [0.27995, "27,99 % (Kirchensteuer 9 %)"]];
const KO_GRENZE = { betrag: [1, 1e7], gebuehr: [0, 1000], spanne: [0, 0.1] };
const Kosten = { offen: false, werte: null };

/** Nur brauchbare Angaben gelten, alles andere faellt auf die Vorgabe zurueck. */
function koPruefe(k) {
  const aus = { ...KO_VORGABE };
  for (const [f, [u, o]] of Object.entries(KO_GRENZE)) if (k && typeof k[f] === "number" && k[f] >= u && k[f] <= o) aus[f] = k[f];
  if (k && KO_STEUER.some(([s]) => s === k.steuer)) aus.steuer = k.steuer;
  return aus;
}
function koWerte() {
  if (!Kosten.werte) { let k = null; try { k = JSON.parse(localStorage.getItem(KO_KEY)); } catch (e) {} Kosten.werte = koPruefe(k); }
  return Kosten.werte;
}
/** Kauf und Verkauf zusammen. Die Spanne faellt je zur Haelfte beim Kauf und beim Verkauf an. */
const koFix = k => 2 * k.gebuehr + k.betrag * k.spanne;

/** Gewinn bei Ziel 1 und Verlust beim Stop in Euro, gekauft am oberen Rand der Zone. */
function koPlan({ ein, stop, ziel }, k = koWerte()) {
  if (!(ein > stop) || !(ziel > ein) || !(stop > 0)) return null;
  const roh = k.betrag * (ziel / ein - 1) - koFix(k), gewinn = roh > 0 ? roh * (1 - k.steuer) : roh, verlust = k.betrag * (1 - stop / ein) + koFix(k);
  return { gewinn, verlust, crv: Math.max(0, gewinn) / verlust };
}
/** Durchschnittlicher Ertrag eines Plans nach Kosten; Gewinne und Verluste sind hier verrechnet. */
function koErtrag(proz, k = koWerte()) { const n = proz - koFix(k) / k.betrag; return n > 0 ? n * (1 - k.steuer) : n; }

const koEuro = v => { const d = Math.abs(v) < 9.995 ? 2 : 0, t = Math.abs(v).toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d }); return (v < 0 ? "−" : "+") + t + " €"; };
const koProz = (v, d = 2) => (v * 100).toLocaleString("de-DE", { maximumFractionDigits: d }).replace("-", "−") + " %";
function koZeile(plan) {
  const n = koPlan(plan);
  return n ? `<div class="ko-zeile">Nach Kosten <b class="${n.gewinn > 0 ? "pos" : "neg"}">${koEuro(n.gewinn)}</b> oder <b class="neg">${koEuro(-n.verlust)}</b>, C/R ${fmtNum(n.crv, "", 1)}${infoIcon("kosten")}</div>` : "";
}

/** Angaben und was sie im Schnitt bedeuten. `ertrag` stammt aus data/punkte_studie.json. */
function koHtml(ertrag, k = koWerte()) {
  const feld = (f, name, wert, einheit) => `<label>${name}<span><input inputmode="decimal" data-ko="${f}" value="${String(wert).replace(".", ",")}">${einheit}</span></label>`;
  const netto = ertrag && koErtrag(ertrag.proz, k);
  return `<details class="ko"${Kosten.offen ? " open" : ""}><summary>Deine Kosten: ${koProz(koFix(k) / k.betrag)} je Kauf und Verkauf</summary>
    <div class="ko-felder">${feld("betrag", "Betrag je Kauf", k.betrag, "€")}${feld("gebuehr", "Gebühr je Order", k.gebuehr, "€")}${feld("spanne", "Kursspanne", +(k.spanne * 100).toFixed(4), "%")}
      <label>Steuer auf Gewinne<select data-ko="steuer">${KO_STEUER.map(([s, t]) => `<option value="${s}"${s === k.steuer ? " selected" : ""}>${t}</option>`).join("")}</select></label></div>
    ${ertrag ? `<p>Im Schnitt brachte ein solcher Plan seit 2011 <b>${koProz(ertrag.proz)}</b> vor Kosten, mit deinen Angaben bleiben <b class="${netto > 0 ? "pos" : "neg"}">${koProz(netto)}</b>. Die Hälfte der Pläne war nach ${ertrag.dauer} Handelstagen beendet. Andere Aktien brachten in derselben Zeit ${koProz(ertrag.andere)} vor Kosten.</p>` : ""}
    <p>Wer seltener handelt, zahlt diese Kosten seltener. Börsensteuern wie in Großbritannien oder Frankreich kommen noch dazu. Deine Angaben bleiben auf diesem Gerät.</p></details>`;
}
function koVerdrahte(box, neu) {
  const d = box.querySelector(".ko"); if (!d) return;
  d.ontoggle = () => { Kosten.offen = d.open; };
  d.querySelectorAll("[data-ko]").forEach(e => e.onchange = () => {
    const f = e.dataset.ko, v = e.value.trim() === "" ? NaN : Number(f === "steuer" ? e.value : e.value.replace(/\./g, "").replace(",", "."));
    Kosten.werte = koPruefe({ ...koWerte(), [f]: f === "spanne" ? v / 100 : v });
    try { localStorage.setItem(KO_KEY, JSON.stringify(Kosten.werte)); } catch (x) {}
    neu();
  });
}
