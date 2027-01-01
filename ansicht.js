"use strict";
/* Vier Bereiche statt einer sieben Bildschirme langen Seite. Alles bleibt im
   Dokument; sichtbar ist, was zum Bereich gehoert (styles.css). */
const ANSICHTEN = ["heute", "entdecken", "chancen", "depot"];

function zeigeAnsicht(a) {
  if (!ANSICHTEN.includes(a)) a = "heute";
  const neu = document.body.dataset.ansicht !== a;
  if (neu && a !== "depot") vtPause();                    // der Pause-Knopf steht nur im Depot
  document.body.dataset.ansicht = a;
  document.querySelectorAll("#nav [data-zu]").forEach(b => {
    if (b.dataset.zu === a) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  try { history.replaceState(null, "", "#" + a); } catch (e) {}
  if (neu) window.scrollTo({ top: 0, behavior: "instant" });
  /* Laufband und Diagramme messen ihre Breite - verborgen war sie null. */
  window.dispatchEvent(new Event("resize"));
}

/* Dunkel ist die Vorgabe. Die Wahl steht schon im Kopf von index.html, damit die
   Seite nicht erst dunkel aufblitzt. */
function setzeThema(hell) {
  if (hell) document.documentElement.dataset.thema = "hell"; else delete document.documentElement.dataset.thema;
  try { if (hell) localStorage.setItem("ak.thema", "hell"); else localStorage.removeItem("ak.thema"); } catch (e) {}
  $("#thema").setAttribute("aria-label", hell ? "Dunkle Darstellung" : "Helle Darstellung");
  $("#thema").title = hell ? "Dunkle Darstellung" : "Helle Darstellung";
  $("#themafarbe").content = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  /* Diagramme lesen ihre Farben beim Zeichnen; der Rest folgt dem Stylesheet. */
  if (themaMalen && $("#cv")) themaMalen();
  if (DepotUI.series && $("#dpline")) dpDrawLine(DepotUI.series);
  if (DepotUI.rows.length && $("#dppie")) dpDrawPie(DepotUI.rows);
}

function initAnsicht() {
  setzeThema(document.documentElement.dataset.thema === "hell");
  $("#thema").onclick = () => setzeThema(document.documentElement.dataset.thema !== "hell");
  document.querySelectorAll("#nav [data-zu]").forEach(b => b.onclick = () => zeigeAnsicht(b.dataset.zu));
  $("#nav-sichern").onclick = dpExport;
  $("#nav-einlesen").onclick = dpImport;
  window.addEventListener("hashchange", () => zeigeAnsicht(location.hash.slice(1)));
  zeigeAnsicht(location.hash.slice(1));
}
