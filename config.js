"use strict";
/* =====================================================================
   Zentrale Einstellungen des Analyse-Cockpits

   Alles, was eine Entscheidung ist und keine Rechnung, steht hier: Zeitraeume,
   Benchmarks, Zinssatz, Schwellen. Wer eine Zahl im Cockpit nicht
   nachvollziehen kann, soll sie hier finden und aendern koennen, ohne die
   Rechenfunktionen anzufassen.

   Klassisches Script, kein ES-Modul - wie app.js, depot.js und elliott.js.
   ===================================================================== */

const AK_CONFIG = {

  /* ---------- Modul 1: Risiko (Markowitz 1952) ---------- */
  risiko: {
    /** Handelstage je Jahr - der Faktor, mit dem annualisiert wird. */
    handelstage: 252,
    /** Langes Fenster der Volatilitaet in Handelstagen; das kurze ist ein Jahr. */
    fensterLang: 756,
    /** Ab dieser Korrelation zur Benchmark gilt ein Titel als wenig eigenstaendig. */
    korrelationHoch: 0.75,
    korrelationNiedrig: 0.40,
  },

  /* ---------- Modul 2: CAPM (Sharpe 1964) ---------- */
  capm: {
    /** Beta aus Monatsrenditen. Tagesrenditen sind durch nicht gleichzeitige
        Handelszeiten verzerrt - besonders bei auslaendischen Notierungen gegen
        einen US-Index. Fuenf Jahre Monatsdaten sind 60 Punkte: genug fuer eine
        Schaetzung, kurz genug, um das heutige Unternehmen zu beschreiben. */
    jahre: 5,
    minPunkte: 36,
    /** Blume-Anpassung: beta_adj = a * beta_roh + b.
        Betas wandern ueber die Zeit zur Eins; Blume (1971) korrigiert das. */
    blumeA: 0.67,
    blumeB: 0.33,
    /** Marktrisikopraemie. Keine Messgroesse, sondern eine Annahme -
        deshalb hier und mit Spanne in der Anzeige. */
    marktpraemie: 0.055,
    /** Risikofreier Zins: 10-jaehrige US-Staatsanleihe ueber dieselbe
        Kursquelle wie alles andere. ^TNX notiert in Prozent (4,2 = 4,2 %).

        Gilt fuer USD. Fuer einen Euro-Titel waere die Bundesanleihe der
        richtige Massstab - Yahoo fuehrt sie nicht (geprueft: DE10Y-DE.BD,
        ^GDBR10, DE10YT=RR liefern alle leer). Statt still den falschen Zins
        zu nehmen, steht bei Titeln ausserhalb des Dollarraums ein Hinweis.
        Eine Euro-Reihe kommt mit der Faktoren-Action aus Phase 3. */
    rfSymbol: "^TNX",
    rfWaehrung: "USD",
    rfFallback: 0.045,
    rfName: "10-jährige US-Staatsanleihe",
    /** Grenzen der Einordnung. */
    defensiv: 0.8,
    offensiv: 1.2,
  },

  /* ---------- DCF ----------
     Zins und Marktpraemie kommen aus capm - dieselben Annahmen fuer dieselbe
     Groesse. Das Beta wird begrenzt: Ein geschaetztes Beta von 0,2 ergaebe
     Kapitalkosten knapp ueber dem Anleihezins und einen Fantasiewert. */
  dcf: { betaMin: 0.5, betaMax: 2, kreditaufschlag: 0.015, steuersatz: 0.25,
         unplausibelOben: 1.5, unplausibelUnten: -0.8,
         /* Um so viel lag das Umsatzwachstum der folgenden fuenf Jahre in der
            Haelfte der Faelle neben der Regel (Median 5,3 Punkte, 481 Firmenjahre
            2010-2021, scripts/wachstum_befund.py). */
         wachstumsfehler: 0.05,
         /* Wachstum des Betriebsgewinns grosser US-Firmen ueber zehn Jahre, 1951
            bis 1998: [Wachstum, Anteil der Firmen darueber]. Chan, Karceski &
            Lakonishok (2003), Tabelle II, Teil I (B). Je Aktie, mit wieder
            angelegten Dividenden und nur Ueberlebende - also eher zu guenstig. */
         wachstumBisher: [[0.054, 75], [0.081, 60], [0.095, 50], [0.108, 40], [0.129, 25], [0.161, 10], [0.226, 2]] },

  /* ---------- Benchmark je Heimatboerse ----------
     Beta gegen den falschen Index misst vor allem den Wechselkurs und die
     Zeitverschiebung. Ein DAX-Titel gehoert an den DAX. Faellt eine Boerse
     durch das Raster, bleibt der Welt-Index.

     Wo es geht, steht hier ein ETF statt des Index: Kursindizes enthalten keine
     Dividenden, die Aktienrenditen im Cockpit schon. Der STOXX 600 brachte in
     fuenf Jahren 41 Prozent ohne und 62 Prozent mit Ausschuettungen - gegen den
     Kursindex haette jeder Titel ein geschenktes Alpha. Boersen, fuer die kein
     brauchbarer ETF gefunden wurde, stehen in "nurKurs"; das Cockpit sagt es dazu. */
  benchmark: {
    standard: "ACWI",
    standardName: "MSCI ACWI (Welt)",
    jahre: "5y",
    nachBoerse: {
      DE: "EXS1.DE", F: "EXS1.DE", BE: "EXS1.DE", MU: "EXS1.DE", SG: "EXS1.DE",
      HM: "EXS1.DE", DU: "EXS1.DE",
      PA: "EXSA.DE", AS: "EXSA.DE", BR: "EXSA.DE", MI: "EXSA.DE", MC: "EXSA.DE",
      LS: "EXSA.DE", VI: "EXSA.DE", HE: "EXSA.DE", ST: "EXSA.DE", CO: "EXSA.DE",
      OL: "EXSA.DE", IC: "EXSA.DE", AT: "EXSA.DE",
      L: "VUKE.L", SW: "CSSMI.SW",
      T: "1321.T", HK: "2800.HK", AX: "IOZ.AX", TO: "XIC.TO", NZ: "^NZ50",
      SS: "000001.SS", SZ: "399001.SZ", KS: "069500.KS", TW: "0050.TW",
      NS: "NIFTYBEES.NS", BO: "NIFTYBEES.NS", SA: "BOVA11.SA", MX: "^MXX", JO: "^J203.JO",
    },
    namen: {
      "SPY": "S&P 500", "EXS1.DE": "DAX", "EXSA.DE": "STOXX Europe 600",
      "VUKE.L": "FTSE 100", "CSSMI.SW": "SMI", "1321.T": "Nikkei 225",
      "2800.HK": "Hang Seng", "IOZ.AX": "ASX 200", "XIC.TO": "S&P/TSX",
      "069500.KS": "KOSPI 200", "0050.TW": "Taiwan 50",
      "NIFTYBEES.NS": "Nifty 50", "BOVA11.SA": "Bovespa",
      "^NZ50": "NZX 50", "000001.SS": "SSE Composite", "399001.SZ": "SZSE Component",
      "^MXX": "IPC", "^J203.JO": "FTSE/JSE", "ACWI": "MSCI ACWI (Welt)",
    },
    nurKurs: ["000001.SS", "399001.SZ", "^MXX", "^J203.JO"],
    /** US-Notierungen ohne Boersenkuerzel. */
    usa: "SPY",
  },

  /* ---------- Modul 4: Momentum (Jegadeesh & Titman 1993) ---------- */
  momentum: {
    /** [Monate gesamt, ausgelassene Monate am Ende].
        Der letzte Monat bleibt bewusst aussen vor: kurzfristig wirkt ein
        Umkehreffekt, der das Signal sonst verwaessert. */
    fenster: [[12, 1], [6, 1], [3, 0]],
    /** Ab dieser Rendite ueber 36 Monate wird auf das Umkehrrisiko der
        Jahre zwei bis drei hingewiesen. */
    umkehrMonate: 36,
    umkehrSchwelle: 1.0,
    handelstageMonat: 21,
  },

  /* ---------- Modul 8: Verhalten (Kahneman & Tversky 1979) ---------- */
  verhalten: {
    /** Naeher als das am 52-Wochen-Hoch: Ankereffekt-Hinweis. */
    hochNaehe: 0.05,
    /** Lotterie-Profil: rechtsschiefe Renditeverteilung UND hohe Schwankung.
        Beides zusammen, nicht eines davon - ein schiefer, aber ruhiger Titel
        ist keine Lotterie, und ein schwankender ohne Schiefe auch nicht.

        Die Schwellen sind an 13 Titeln abgelesen, nicht gesetzt: Die Schiefe
        der Tagesrenditen reicht dort von −0,65 bis 1,76; ab 0,8 liegen genau
        die Titel, die man als Lotterie erkennen wuerde. Die urspruenglich
        eingetragene Schwelle "groesster Tagesgewinn ueber 10 Prozent" hat auf
        keinem einzigen Titel ausgeloest - sie waere eine Zeile gewesen, die nie
        etwas tut. */
    schiefeSchwelle: 0.8,
    volaSchwelle: 0.35,
    /** Ein Kurssprung ab dieser Groesse in Tagesspannen gilt als auffaellig.
        An denselben 13 Titeln: der groesste Sprung je Titel liegt zwischen
        1,4 und 4,2 Tagesspannen, zwoelf davon unter 2,3. Bei 2,5 bleibt der
        Hinweis selten genug, um etwas zu bedeuten. */
    sprungAtr: 2.5,
    sprungFenster: 21,
  },

  /* ---------- Selten gehandelt ---------- */
  handel: {
    /** Ab diesem Anteil von Tagen ohne Kursaenderung im letzten Jahr warnt die
        Seite unter den Zonen. Tage ohne Aenderung sind das Mass von Lesmond,
        Ogden & Trzcinka (1999) fuer die Kosten eines Handels. Im Korb liegen
        104 von 107 Titeln bei hoechstens 6 %, die drei uebrigen bei 14, 19 und
        44 % - die Schwelle liegt in der Luecke dazwischen.
        Dieselbe Zahl steht als SELTEN_AB in scripts/chancen_core.py. */
    seltenAb: 0.10,
  },

  /* ---------- Module 3 und 5: Faktormodelle ---------- */
  faktoren: {
    /** Datei aus scripts/build_faktoren.py. */
    quelle: "data/faktoren.json",
    /** Querschnittswerte des Korbs, aus scripts/build_mover.js. */
    quelleQuer: "data/quer.json",
    /** Fenster der Regression in Monaten. Fuenf Jahre: lang genug fuer sechs
        Regressoren, kurz genug, um das heutige Unternehmen zu beschreiben. */
    monate: 60,
    minMonate: 36,
    /** Unter so vielen Vergleichstiteln wird kein Perzentil gezeigt - ein Rang
        unter zwanzig Titeln ist eine Zahl ohne Trennschaerfe. */
    minUniversum: 20,
    /** Ab diesem Zuwachs an bereinigtem R² tragen Profitabilitaet und
        Investition beim einzelnen Titel sichtbar etwas bei. */
    zugewinnSichtbar: 0.02,
  },

  /* ---------- Modul 1b: Portfolio ---------- */
  portfolio: {
    /** Fenster der Kovarianzschaetzung in Monaten. */
    monate: 60,
    minMonate: 24,
    /** Ab diesem Ueberhang zwischen Risikoanteil und Gewicht wird eine
        Position als Risikoschwerpunkt benannt. Fuenf Prozentpunkte: darunter
        ist der Unterschied kleiner als die Schaetzunsicherheit. */
    ueberhangWarnung: 0.05,
    /** Ab dieser Korrelation zum Rest des Depots gilt eine Position als
        wenig eigenstaendig. */
    korrHoch: 0.7,
  },

  /* ---------- Depotblick (berater.js) ----------
     Alle Zahlen sind gesetzte Faustregeln, keine Messergebnisse. */
  berater: {
    /** So viele Methoden mit Daten braucht eine Gruppe, um mitzureden. */
    minMethoden: 3,
    /** Ueberhang (dafuer minus dagegen, geteilt durch alle), ab dem eine Gruppe eine Richtung hat. */
    stimme: 0.34,
    /** Breite der Einstiegszone ueber der Unterstuetzung, wie ZONENBREITE in analyse(). */
    zonenbreite: 0.035,
    /** Einzelaktie: Obergrenze je Emittent fuer gewoehnliche Fonds nach EU-Recht (OGAW). */
    klumpen: 0.10,
    sektor: 0.30, krypto: 0.10, klein: 0.01,
    /** Korrelation, ab der zwei Positionen als fast gleichlaufend gelten. */
    gleichlauf: 0.8,
    /** Vorschlaege: Mindestverhaeltnis Chance zu Risiko, geprueft und gezeigt. */
    crv: 1.5, kandidaten: 12, ideen: 5,
  },

  /* ---------- Gesamt-Score ----------
     Bewusst abschaltbar und bewusst mit sichtbaren Gewichten. Die Zahlen hier
     sind eine ENTSCHEIDUNG. Geprueft mit scripts/gewicht_befund.py (30.12.2026):
     Vier andere Gewichtungen, bestimmt aus frueheren Jahren, schlugen sie
     danach nicht verlaesslich - deshalb blieben sie. Wer sie aendert, aendert das
     Ergebnis, und genau das soll sichtbar sein. */
  score: {
    /** Standardgewichte der Bausteine. Fehlt ein Baustein, wird ueber die
        vorhandenen neu normiert - ein fehlender Wert zaehlt nicht als null. */
    gewichte: {
      momentum: 0.25,
      ruhe: 0.15,
      qualitaet: 0.25,
      bewertung: 0.20,
      profitabilitaet: 0.15,
    },
    /** Dieselbe Rechnung, aber nur mit den Bausteinen, die sich
        vergangenheitsfest pruefen lassen. scripts/score_befund.js benutzt
        diese Gewichte - alles andere liegt nur als heutiger Stand vor. */
    gewichteMessbar: { momentum: 0.6, ruhe: 0.4 },
    /** Unter so vielen vorhandenen Bausteinen wird kein Score gezeigt. Aus
        zwei von fuenf eine Gesamtnote zu bilden hiesse, drei Luecken als
        Zustimmung zu lesen. */
    minBausteine: 3,
    /** Gemessen mit scripts/score_befund.js, Stand 18.11.2026. Steht in der
        Anzeige neben dem Score - eine Zahl ohne ihren gemessenen Wert ist
        genau das, was dieses Projekt beim Elliott-Modul schon einmal
        entfernt hat.

        Das Ergebnis: Ueber 103 monatliche Stichtage brachte das oberste
        Fuenftel nach Score 1,10 % im Folgemonat, das unterste 1,13 %. Die
        Spanne liegt damit bei −0,02 % mit einem Band von −1,31 bis +1,31 -
        also nichts. Ueber drei Monate dasselbe Bild (−0,07 %).

        Das heisst nicht, dass der Score nutzlos ist; es heisst, dass er als
        RANGFOLGE in diesem Korb nichts vorhersagt. Als Zusammenfassung der
        Bausteine bleibt er brauchbar - solange niemand ihn fuer eine
        Prognose haelt. Genau deshalb steht die Zahl in der Anzeige. */
    befund: {
      titel: 108, stichtage: 103, tage: 21,
      spanne: -0.0002, lo: -0.0131, hi: 0.0131,
      anteilPositiv: 0.573,
      obenMittel: 0.0110, untenMittel: 0.0113,
    },
  },

  /* ---------- Darstellung ---------- */
  anzeige: {
    /** Haltbarkeit des Zwischenspeichers fuer Zins und Benchmark. */
    cacheMs: 6 * 60 * 60 * 1000,
  },
};
