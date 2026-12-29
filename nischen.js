"use strict";
/* =====================================================================
   Nischen: enge Themen, die sich aus Wirtschaft und Geopolitik ergeben

   data/nischen.json        von Hand recherchiert, jede Tatsache mit Quelle und Datum
   data/nischen_markt.json  werktags gerechnet (scripts/build_nischen.js)

   Tatsache, Deutung und Gegenargument stehen getrennt. Absichten von Staaten
   sind nie belegt, nur gedeutet - so heissen sie hier auch.
   ===================================================================== */
const Nischen = { d: null, markt: {}, offen: null };

/* Einklappen mit Gedaechtnis, wie bei den uebrigen Abschnitten. */
function klappbar(koerper, knopf, name) {
  let offen = true;
  try { offen = localStorage.getItem(name) !== "0"; } catch (e) {}
  const male = () => { koerper.style.display = offen ? "" : "none"; knopf.textContent = offen ? "Einklappen" : "Ausklappen"; };
  male();
  knopf.onclick = () => { offen = !offen; try { localStorage.setItem(name, offen ? "1" : "0"); } catch (e) {} male(); };
}
const nsDatum = s => String(s).split("-").reverse().join(".");
const nsLink = (u, t) => /^https:\/\//.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>` : esc(t);

async function initNischen() {
  const box = $("#nischenbody");
  if (!box) return;
  klappbar(box, $("#nischentoggle"), "ak.nischen.open");
  await ladeNischen();
}
async function ladeNischen() {
  const hole = f => fetch(f, { cache: "no-cache" }).then(r => r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status)));
  const [d, m] = await Promise.all([hole("data/nischen.json").catch(() => null), hole("data/nischen_markt.json").catch(() => null)]);
  if (!d && Nischen.d) return;                  // alter Stand ist besser als keiner
  if (!d) { $("#nischenmeta").textContent = "gerade nicht verfügbar"; return; }
  Nischen.d = d; Nischen.markt = (m && m.titel) || {};
  const alt = (Date.now() - Date.parse(d.stand)) / 86400000;
  $("#nischenmeta").innerHTML = `Recherche vom <b>${esc(nsDatum(d.stand))}</b>${alt > 45 ? " · älter als sechs Wochen, Lage bitte prüfen" : ""}${m ? ` · Kennzahlen vom <b>${esc(nsDatum(m.stand))}</b>` : ""}`;
  zeigeNischen();
}

function zeigeNischen() {
  const { d } = Nischen, box = $("#nischenbody");
  box.innerHTML = `<p class="ns-lage">${esc(d.lage.text)} <span>Quellen: ${d.lage.quellen.map(q => nsLink(q[1], q[0])).join(", ")}</span></p>
    <div class="ns-karten">${d.nischen.map(n => `<button class="ns-karte${n.id === Nischen.offen ? " on" : ""}" data-id="${esc(n.id)}" aria-expanded="${n.id === Nischen.offen}">
      <b>${esc(n.titel)}</b><span>${esc(n.kurz)}</span></button>`).join("")}</div>
    <div id="ns-detail"></div>`;
  box.querySelectorAll(".ns-karte").forEach(k => k.onclick = () => {
    Nischen.offen = Nischen.offen === k.dataset.id ? null : k.dataset.id;
    zeigeNischen();
    const z = $("#ns-detail"); if (Nischen.offen && z.scrollIntoView) z.scrollIntoView({ block: "nearest" });
  });
  const n = d.nischen.find(x => x.id === Nischen.offen);
  if (!n) return;
  const liste = a => `<ul>${a.map(x => `<li>${x}</li>`).join("")}</ul>`;
  const ziel = $("#ns-detail");
  ziel.innerHTML = `<div class="ns-detail"><h3>${esc(n.titel)}</h3><p>${esc(n.these)}</p>
    <div class="ns-spalten">
      <section><h4>Belegt</h4>${liste(n.fakten.map(f => `${esc(f.t)} <small>${nsLink(f.u, f.q)}, ${esc(nsDatum(f.d))}</small>`))}</section>
      <section><h4>Deutung der Absichten</h4><p>${esc(n.absicht)}</p></section>
      <section><h4>Was dagegen spricht</h4>${liste(n.dagegen.map(esc))}</section>
    </div>
    <div class="ns-tab"></div>
    <button class="ch-btn ns-mehr">Weitere Titel zu diesem Thema suchen</button>
    <p class="cp-fuss">▲ spricht dafür · ● neutral · ▼ spricht dagegen, je Methode. Klick auf einen Titel zeigt jede einzelne. Die Auswahl ist redaktionell, unvollständig und keine Kaufempfehlung.</p></div>`;
  const zeilen = n.titelliste.map(t => {
    const m = Nischen.markt[t.s];
    return { s: t.s, n: (m && m.n) || t.s, grund: t.rolle, c: "", e: "", sec: (m && m.sec) || "", etf: !!m && m.typ === "ETF", erg: m && m.gruppen ? m : null };
  });
  rundumTabelle(ziel.querySelector(".ns-tab"), zeilen);
  ziel.querySelector(".ns-mehr").onclick = () => sucheStarten(n.frage);
}
