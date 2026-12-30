#!/usr/bin/env python3
"""Gemeinsamer Rechenkern fuer die DCF-Bewertung.

Ohne Netzzugriff und ohne externe Bibliotheken: reine Funktionen, die
Zahlen entgegennehmen und Zahlen zurueckgeben. Dadurch kann dieselbe
Logik in der GitHub Action und im MCP-Server laufen.

Selbsttest:
    python3 scripts/dcf_core.py
"""

# Nur Rueckfall, wenn der Aufrufer keinen Zins uebergibt. Bis Dezember 2026
# standen hier 2,5 Prozent - weit unter der tatsaechlichen Anleiherendite. Das
# drueckte den WACC und hob jeden Modellwert. Die Oberflaeche uebergibt den
# tagesaktuellen Zins.
RISIKOFREIER_ZINS = 4.5
MARKTRISIKOPRAEMIE = 5.5
FREMDKAPITALKOSTEN = 6.0
STEUERSATZ = 25.0
TERMINAL_WACHSTUM = 2.0

WACHSTUM_DECKEL = 15.0
WACHSTUM_FALLBACK = 5.0
BETA_FALLBACK = 1.0

# Fuer welche Geschaeftsmodelle eine Cashflow-DCF nicht traegt.
# Geprueft wird der SIC-Schluessel der SEC, nicht der Sektorname: In der
# Ticker-Datenbank steht Visa unter "Financials", obwohl es ein
# Zahlungsdienstleister mit ganz normalem Cashflow ist - eine Ausgrenzung nach
# Sektor haette es faelschlich mit erwischt. Der SIC-Schluessel trennt sauber:
# JPMorgan 6021 (National Commercial Banks), Visa 7389 (Business Services).
#
# 6000-6499  Banken, Kreditinstitute, Broker, Versicherer: Zinsgeschaeft und
#            Kredite sind operatives Geschaeft, freier Cashflow sagt nichts.
# 6500-6599  Immobilien, 6798 REIT: werden ueber FFO bewertet, nicht ueber FCF.
SIC_UNGEEIGNET = ((6000, 6499), (6500, 6599), (6798, 6798))


def dcf_ungeeignet(sic):
    """(True, Grund) wenn eine Cashflow-DCF fuer dieses Geschaeftsmodell
       methodisch nicht traegt. Ohne SIC-Schluessel wird nichts ausgeschlossen."""
    try:
        n = int(str(sic).strip())
    except (TypeError, ValueError):
        return False, None
    for von, bis in SIC_UNGEEIGNET:
        if von <= n <= bis:
            grund = ("Banken und Versicherer" if n <= 6499 else "Immobiliengesellschaften")
            return True, (
                "SIC %d: Für %s trägt eine Cashflow-DCF nicht - "
                "Zins- und Kreditgeschäft ist hier operatives Geschäft. "
                "Üblich sind stattdessen Dividendenbarwert- oder "
                "Residualgewinnmodelle." % (n, grund))
    return False, None


# Ab welchem Rueckstand das letzte Jahr als Ausreisser gilt.
SCHWACHES_JAHR = 0.80


def basis_cashflow(cfo, capex, umsatz, verguetung=None):
    """Freier Cashflow, von dem aus fortgeschrieben wird: (Wert, Anzahl Jahre).

    cfo, capex, umsatz: {Jahr: Betrag}. Normalerweise zaehlt das letzte
    Geschaeftsjahr. Lag dessen Marge mindestens ein Fuenftel unter dem Schnitt
    der letzten drei Jahre, gilt die Schnittmarge mal letztem Umsatz.

    Warum nicht immer der Schnitt? Gemessen an 319 Firmenjahren von 2011 bis
    2023 (scripts/basis_befund.py): Nach einem SCHWACHEN Jahr trifft er die
    folgenden drei Jahre deutlich besser, nach einem STARKEN deutlich schlechter
    - hoehere Margen bleiben meist. Nach einem Jahr mit negativem Cashflow
    erholte sich nur die Haelfte; dort wird nichts geschoent.

    verguetung: Verguetung in Aktien je Jahr. Sie steht im operativen Cashflow
    als "nicht zahlungswirksam" wieder drin, ist aber Lohn: Bezahlt wird er von
    den Aktionaeren, deren Anteil schrumpft - oder in bar, wenn die Firma die
    neuen Aktien zurueckkauft. Das Modell teilt durch die HEUTIGE Aktienzahl,
    also muss der Aufwand vom Cashflow weg. Nennt das letzte Jahr eine
    Verguetung, zaehlen nur Jahre, die ebenfalls eine nennen.
    """
    jahre = sorted((int(j) for j in cfo if j in capex), reverse=True)
    if not jahre:
        return None, 0
    j0, lohn = jahre[0], verguetung or {}
    if str(j0) in lohn:
        jahre = [j for j in jahre if str(j) in lohn]
    else:
        lohn = {}
    frei = {j: cfo[str(j)] - abs(capex[str(j)]) - abs(lohn.get(str(j)) or 0) for j in jahre}
    fenster = [j0, j0 - 1, j0 - 2]
    if frei[j0] <= 0 or any(j not in frei or not (umsatz.get(str(j)) or 0) > 0 for j in fenster):
        return frei[j0], 1
    marge = {j: frei[j] / umsatz[str(j)] for j in fenster}
    schnitt = sum(marge.values()) / 3
    if marge[j0] <= SCHWACHES_JAHR * schnitt:
        return schnitt * umsatz[str(j0)], 3
    return frei[j0], 1


def wachstum_ableiten(umsatzwachstum=None):
    """Phase-1- und Phase-2-Wachstum wie in vxCollect.

    umsatzwachstum als Anteil (0.12 fuer 12 Prozent) oder None.
    Rueckgabe: (g1, g2, quelle) mit g1/g2 in Prozent.
    """
    if umsatzwachstum is None:
        g1 = WACHSTUM_FALLBACK
        quelle = "Kein Umsatzwachstum verfügbar – Fallback %s Prozent." % g1
    else:
        roh = umsatzwachstum * 100
        g1 = max(0.0, min(WACHSTUM_DECKEL, roh))
        gedeckelt = " (gedeckelt)" if roh > WACHSTUM_DECKEL else ""
        quelle = "Umsatzwachstum %s Prozent%s." % (("%.1f" % roh).replace(".", ","), gedeckelt)
    return round(g1, 2), round(max(2.0, g1 / 2), 2), quelle


def beta_blume(beta):
    """Beta nach Blume (1971) zur Eins gezogen - dieselbe Anpassung wie in config.js.

    Kapitalkosten blicken nach vorn, ein gemessenes Beta zurueck.
    """
    return 0.67 * beta + 0.33


def kapitalkosten(beta=None, marktkap_mio=None, fremdkapital_mio=None,
                  risikofreier_zins=RISIKOFREIER_ZINS,
                  marktrisikopraemie=MARKTRISIKOPRAEMIE,
                  fremdkapitalkosten=FREMDKAPITALKOSTEN,
                  steuersatz=STEUERSATZ):
    """WACC nach CAPM, gewichtet mit der Kapitalstruktur."""
    hinweise = []
    beta_fallback = beta is None
    if beta_fallback:
        beta = BETA_FALLBACK
        hinweise.append("Kein Beta - Marktdurchschnitt 1.0 angesetzt.")
    elif beta > 2 or beta < 0.2:
        hinweise.append("Beta %s ist ungewoehnlich - Herkunft pruefen." % beta)
    if not beta_fallback:
        beta = beta_blume(beta)

    ke = risikofreier_zins + beta * marktrisikopraemie
    kd_netto = fremdkapitalkosten * (1 - steuersatz / 100)

    fk = fremdkapital_mio or 0.0
    if fremdkapital_mio is None:
        hinweise.append("Kein Fremdkapital - WACC entspricht den EK-Kosten.")

    wacc = None
    anteil_e = None
    if marktkap_mio:
        gesamt = marktkap_mio + fk
        anteil_e = marktkap_mio / gesamt * 100
        wacc = ke * (marktkap_mio / gesamt) + kd_netto * (fk / gesamt)
    else:
        hinweise.append("Keine Marktkapitalisierung - WACC nicht gewichtbar.")

    return {
        "beta": beta,
        "beta_ist_fallback": beta_fallback,
        "eigenkapitalkosten_prozent": round(ke, 2),
        "fremdkapitalkosten_nach_steuern_prozent": round(kd_netto, 2),
        "anteil_eigenkapital_prozent": round(anteil_e, 1) if anteil_e else None,
        "wacc_prozent": round(wacc, 2) if wacc else None,
        "hinweise": hinweise,
    }


def rechne_dcf(fcf0, wacc, terminal_wachstum, g1, g2, jahre=10,
               jahresmitte=True, vergangen=0.0):
    """Zweiphasige DCF. Gibt (Barwert Prognose, Barwert Terminal Value).

    Gibt None zurueck, wenn der WACC nicht ueber dem ewigen Wachstum liegt -
    dann divergiert der Terminal Value.

    jahresmitte: Cashflows fallen ueber das Jahr verteilt an, nicht gebuendelt
    am 31.12. Abgezinst wird deshalb ueber 0,5 / 1,5 / 2,5 Jahre statt ueber
    1 / 2 / 3. Das ist die uebliche Konvention; die fruehere Abzinsung zum
    Jahresende unterschaetzte den Wert je nach Zinssatz um 3 bis 4 Prozent.

    vergangen: Jahre seit dem Bilanzstichtag, auf den sich fcf0 bezieht. Der
    Kurs, gegen den verglichen wird, ist von HEUTE. Liegt der Abschluss neun
    Monate zurueck, sind drei Viertel des ersten Prognosejahres schon verdient
    (und stecken in den heutigen Nettoschulden), und alles Uebrige liegt neun
    Monate naeher. Ohne das bewertete das Modell das Unternehmen zum
    Bilanzstichtag - im Dezember also fast ein Jahr zu alt und bei neun Prozent
    Diskontsatz um rund fuenf Prozent zu niedrig.
    """
    if wacc <= terminal_wachstum:
        return None

    w = wacc / 100
    gt = terminal_wachstum / 100
    versatz = 0.5 if jahresmitte else 0.0
    barwert = 0.0
    fcf = fcf0

    for jahr in range(1, jahre + 1):
        fcf *= 1 + (g1 / 100 if jahr <= jahre / 2 else g2 / 100)
        beginn = max(jahr - 1, vergangen)
        rest = max(0.0, jahr - beginn)           # noch ausstehender Teil des Jahres
        barwert += fcf * rest / (1 + w) ** (jahr - versatz * rest - vergangen)

    # Der Terminal Value wird mit demselben Versatz abgezinst wie der Cashflow
    # des letzten Prognosejahres - sonst klaffte zwischen Jahr 10 und der
    # ewigen Rente ein halbes Jahr Luecke.
    tv = fcf * (1 + gt) / (w - gt)
    return barwert, tv / (1 + w) ** (jahre - versatz - vergangen)


def bewerte(fcf0, wacc, terminal_wachstum, g1, g2,
            nettoverschuldung_mio=None, anteile_mio=None, kurs=None, vergangen=0.0):
    """Bewertungsbruecke von Cashflow bis Wert je Anteil.

    nettoverschuldung_mio schliesst Anteile fremder Gesellschafter ein: Der
    Cashflow gehoert auch ihnen, der Aktienkurs nicht.
    """
    res = rechne_dcf(fcf0, wacc, terminal_wachstum, g1, g2, vergangen=vergangen)
    if res is None:
        return None

    pv_prognose, pv_tv = res
    ev = pv_prognose + pv_tv
    ekw = ev - nettoverschuldung_mio if nettoverschuldung_mio is not None else None
    je_anteil = ekw / anteile_mio if (ekw is not None and anteile_mio) else None

    return {
        "barwert_prognose_mio": round(pv_prognose, 1),
        "barwert_terminal_value_mio": round(pv_tv, 1),
        "terminal_value_anteil_prozent": round(pv_tv / ev * 100, 1),
        "unternehmenswert_mio": round(ev, 1),
        "eigenkapitalwert_mio": round(ekw, 1) if ekw is not None else None,
        "modellwert_je_anteil": round(je_anteil, 2) if je_anteil else None,
        "abweichung_prozent": (round((je_anteil / kurs - 1) * 100, 1)
                               if (je_anteil and kurs) else None),
    }


def matrix(fcf0, wacc_mitte, terminal_mitte, g1, g2,
           nettoverschuldung_mio=0.0, anteile_mio=None, kurs=None,
           schritt=0.5, felder=7):
    """Sensitivitaetsmatrix: Zeilen = ewiges Wachstum, Spalten = WACC."""
    if not anteile_mio:
        return None

    rand = felder // 2
    spanne = range(-rand, rand + 1)
    wacc_werte = [round(wacc_mitte + i * schritt, 2) for i in spanne]
    term_werte = [round(terminal_mitte + i * schritt, 2) for i in spanne]

    zeilen = []
    alle = []
    for g in term_werte:
        zeile = []
        for w in wacc_werte:
            res = rechne_dcf(fcf0, w, g, g1, g2)
            if res is None:
                zeile.append(None)
                continue
            wert = (res[0] + res[1] - nettoverschuldung_mio) / anteile_mio
            zeile.append(round(wert, 2))
            alle.append(wert)
        zeilen.append(zeile)

    return {
        "terminal_wachstum_werte_prozent": term_werte,
        "wacc_werte_prozent": wacc_werte,
        "matrix": zeilen,
        "spannweite_je_anteil": ([round(min(alle), 2), round(max(alle), 2)]
                                 if alle else None),
        "anteil_ueber_kurs_prozent": (
            round(sum(1 for v in alle if v > kurs) / len(alle) * 100, 1)
            if (kurs and alle) else None),
    }


def ist_teilumsatz(umsatz, *gewinne):
    """Ist diese Umsatzreihe nur ein Teilbetrag?

    Autohome meldet unter "Revenues" den Umsatz mit nahestehenden Firmen (0,3
    Milliarden), der ganze (6,5) steht unter einem anderen Namen. Ein Umsatz, der
    in den meisten Jahren kleiner ist als Rohgewinn oder Gewinn, kann nicht der
    ganze sein. Den groessten Wert zu nehmen waere falsch: Bei Mastercard ist das
    der Umsatz vor Rabatten. Reihen sind {Jahr: Wert}.
    """
    for g in gewinne:
        jahre = [j for j in umsatz if g.get(j) is not None and umsatz[j] > 0]
        if len(jahre) >= 2 and 2 * sum(g[j] > umsatz[j] for j in jahre) > len(jahre):
            return True
    return False


def _selbsttest():
    """Prueft die Rechnung gegen von Hand nachvollziehbare Werte."""
    fehler = 0

    # Ewige Rente ohne Wachstum: 100 / 10 % = 1000, abgezinst zur Jahresmitte
    # also 1000 * 1,1^0,5. Zum Jahresende waeren es glatt 1000.
    r = rechne_dcf(100, 10, 0, 0, 0)
    erwartet = 1000 * 1.10 ** 0.5
    if abs(r[0] + r[1] - erwartet) > 1:
        print("  FEHLER ewige Rente (Jahresmitte): %.1f statt ~%.1f"
              % (r[0] + r[1], erwartet))
        fehler += 1

    r_ende = rechne_dcf(100, 10, 0, 0, 0, jahresmitte=False)
    if abs(r_ende[0] + r_ende[1] - 1000) > 1:
        print("  FEHLER ewige Rente (Jahresende): %.1f statt ~1000"
              % (r_ende[0] + r_ende[1]))
        fehler += 1

    # Der Versatz muss den Wert genau um den halben Zinsschritt anheben
    if abs(sum(r) / sum(r_ende) - 1.10 ** 0.5) > 1e-9:
        print("  FEHLER: Jahresmitte hebt den Wert nicht um (1+w)^0,5")
        fehler += 1

    # Ein volles Jahr nach dem Stichtag ist die Bewertung dieselbe wie mit dem
    # naechsten Jahr als Basis: Jahr 1 ist vorbei, alles andere rueckt nach.
    # Bei gleichbleibendem Wachstum gibt es dafuer die geschlossene Formel.
    r1 = rechne_dcf(100, 9, 3, 3, 3, vergangen=1.0)
    soll = 103 * 1.03 / (0.09 - 0.03) * 1.09 ** 0.5
    if abs(sum(r1) - soll) > 1e-6:
        print("  FEHLER ein Jahr nach Stichtag: %.4f statt %.4f" % (sum(r1), soll))
        fehler += 1
    # Und dazwischen liegt der Wert zwischen beiden Enden, ohne Sprung
    kette = [sum(rechne_dcf(100, 9, 2, 8, 4, vergangen=v / 10)) for v in range(0, 14)]
    if any(abs(b / a - 1) > 0.02 for a, b in zip(kette, kette[1:])):
        print("  FEHLER: Sprung beim Fortschreiben auf heute")
        fehler += 1
    # Basisjahr: normal, schwach, stark, Verlust, Luecke
    ums = {"2025": 100.0, "2024": 100.0, "2023": 50.0}
    inv = {"2025": 10.0, "2024": -10.0, "2023": 5.0}
    for letztes, soll in ((30, (20, 1)), (20, (50 / 3, 3)), (90, (80, 1)), (5, (-5, 1))):
        ist = basis_cashflow({"2025": letztes, "2024": 30.0, "2023": 15.0}, inv, ums)
        if abs(ist[0] - soll[0]) > 1e-9 or ist[1] != soll[1]:
            print("  FEHLER Basisjahr: %s statt %s" % (ist, soll))
            fehler += 1
    drei = {"2025": 30.0, "2024": 30.0, "2023": 15.0}
    for lohn, soll in (({"2025": 4.0, "2024": 4.0, "2023": 2.0}, (16.0, 1)),
                       ({"2025": 10.0, "2024": 1.0, "2023": 0.0}, (100 * (0.10 + 0.19 + 0.20) / 3, 3)),
                       ({"2025": 10.0}, (10.0, 1)), ({"2024": 5.0}, (20.0, 1))):
        ist = basis_cashflow(drei, inv, ums, lohn)
        if abs(ist[0] - soll[0]) > 1e-9 or ist[1] != soll[1]:
            print("  FEHLER Aktienverguetung %s: %s statt %s" % (lohn, ist, soll))
            fehler += 1
    if basis_cashflow({"2025": 20.0, "2023": 15.0}, inv, ums) != (10.0, 1):
        print("  FEHLER: Schnitt trotz fehlendem Jahr")
        fehler += 1
    if abs(beta_blume(1) - 1) > 1e-12 or abs(beta_blume(2) - 1.67) > 1e-12:
        print("  FEHLER: Blume-Anpassung")
        fehler += 1

    # Ungeeignete Geschaeftsmodelle erkennen
    for sic, soll in ((6021, True), (6798, True), (7389, False),
                      (3711, False), (None, False), ("", False)):
        ist, _ = dcf_ungeeignet(sic)
        if ist != soll:
            print("  FEHLER SIC %s: %s statt %s" % (sic, ist, soll))
            fehler += 1

    if rechne_dcf(100, 2, 3, 5, 5) is not None:
        print("  FEHLER: WACC <= ewiges Wachstum nicht abgefangen")
        fehler += 1

    a = sum(rechne_dcf(100, 8, 2, 5, 3))
    b = sum(rechne_dcf(100, 9, 2, 5, 3))
    if not b < a:
        print("  FEHLER: hoeherer WACC senkt den Wert nicht")
        fehler += 1

    g1, g2, _ = wachstum_ableiten(0.42)
    if g1 != WACHSTUM_DECKEL or g2 != WACHSTUM_DECKEL / 2:
        print("  FEHLER Deckel: g1=%s, g2=%s" % (g1, g2))
        fehler += 1

    _, g2b, _ = wachstum_ableiten(0.01)
    if g2b != 2.0:
        print("  FEHLER Untergrenze: g2=%s statt 2.0" % g2b)
        fehler += 1

    m = matrix(100, 8, 2, 5, 3, nettoverschuldung_mio=0, anteile_mio=10)
    mitte = m["matrix"][3]
    if len(m["matrix"]) != 7 or len(mitte) != 7:
        print("  FEHLER: Matrix hat nicht 7x7 Felder")
        fehler += 1
    elif not all(mitte[i] > mitte[i + 1] for i in range(6)):
        print("  FEHLER: Matrix faellt nicht monoton mit steigendem WACC")
        fehler += 1

    # Teilumsatz: Autohome und eine Bank fallen auf, Mastercard und ein
    # einzelnes Jahr mit Sondergewinn nicht
    for soll, umsatz, *gewinne in (
            (True, {"2024": 306, "2025": 326}, {"2024": 5556, "2025": 4668}, {"2024": 1600, "2025": 1443}),
            (True, {"2024": 65, "2025": 66, "2026": 81}, {}, {"2024": 450, "2025": 433, "2026": 490}),
            (False, {"2020": 15301, "2021": 18884}, {}, {"2020": 6411, "2021": 8687}),
            (False, {"2023": 100, "2024": 100, "2025": 100}, {}, {"2023": 9, "2024": 140, "2025": 8})):
        if ist_teilumsatz(umsatz, *gewinne) != soll:
            print("  FEHLER: Teilumsatz falsch erkannt: %s" % umsatz)
            fehler += 1

    print("Selbsttest bestanden." if not fehler else "%d Fehler." % fehler)
    return fehler == 0


if __name__ == "__main__":
    _selbsttest()
