"use strict";
/* Vier Bereiche statt einer sieben Bildschirme langen Seite. Alles bleibt im
   Dokument; sichtbar ist, was zum Bereich gehoert (styles.css). */
const ANSICHTEN = ["heute", "entdecken", "chancen", "depot"];

function zeigeAnsicht(a) {
  if (!ANSICHTEN.includes(a)) a = "heute";
  const neu = document.body.dataset.ansicht !== a;
  document.body.dataset.ansicht = a;
  document.querySelectorAll("#nav [data-zu]").forEach(b => {
    if (b.dataset.zu === a) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  try { history.replaceState(null, "", "#" + a); } catch (e) {}
  if (neu) window.scrollTo({ top: 0, behavior: "instant" });
  /* Laufband und Diagramme messen ihre Breite - verborgen war sie null. */
  window.dispatchEvent(new Event("resize"));
}

function initAnsicht() {
  document.querySelectorAll("#nav [data-zu]").forEach(b => b.onclick = () => zeigeAnsicht(b.dataset.zu));
  $("#nav-sichern").onclick = dpExport;
  $("#nav-einlesen").onclick = dpImport;
  window.addEventListener("hashchange", () => zeigeAnsicht(location.hash.slice(1)));
  zeigeAnsicht(location.hash.slice(1));
}
