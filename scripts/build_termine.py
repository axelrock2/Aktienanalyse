#!/usr/bin/env python3
"""Erzeugt data/termine.json - naechste Quartalszahlen und Dividendentermine.

Quelle ist die Uebersichtsseite von stockanalysis.com, gelesen ueber
market_source.py. Dort heisst das Feld "Earnings Date", wenn das Unternehmen den
Termin genannt hat, und "Est. Earnings", wenn er geschaetzt ist. Diese
Unterscheidung bleibt erhalten ("g": 1) - ein geschaetzter Termin darf auf der
Seite nicht wie ein bestaetigter aussehen.

Format je Titel: {"z": "2027-01-28", "g": 1, "d": "2027-03-30"}
    z = Quartalszahlen, g = geschaetzt, d = Tag ohne Dividende (ex)
Vergangene Termine fallen weg.

Aufruf:  python3 scripts/build_termine.py [SYMBOL ...]     mit Symbolen nur Anzeige
"""
import concurrent.futures
import datetime
import json
import os
import sys
import time

import market_source

HIER = os.path.dirname(os.path.abspath(__file__))
ZIEL = os.path.join(HIER, "..", "data", "termine.json")
LISTEN = ("chancen_watchlist.txt", "fundamentals_watchlist.txt")
MINDESTANTEIL = 0.7


def datum(text):
    """'Jan 28, 2027' -> '2027-01-28'. Anderes -> None."""
    try:
        return datetime.datetime.strptime((text or "").strip(), "%b %d, %Y").date().isoformat()
    except ValueError:
        return None


def termine_aus(tab, heute):
    """Kuenftige Termine aus der Kennzahlentabelle, heute eingeschlossen."""
    feld = lambda name: datum((tab.get(name) or [""])[0])
    aus = {}
    fest, geschaetzt = feld("Earnings Date"), feld("Est. Earnings")
    if fest and fest >= heute:
        aus["z"] = fest
    elif geschaetzt and geschaetzt >= heute:
        aus["z"], aus["g"] = geschaetzt, 1
    ex = feld("Ex-Dividend Date")
    if ex and ex >= heute:
        aus["d"] = ex
    return aus


def hole(sym):
    """Termine eines Titels, {} ohne Termin, None ohne Antwort."""
    url, _ = market_source._pfad(sym)
    html = market_source._lade(url) if url else None
    time.sleep(0.5)                          # hoeflich bleiben
    tab = market_source._tabelle(html) if html else None
    return termine_aus(tab, datetime.date.today().isoformat()) if tab else None


def main():
    if sys.argv[1:]:
        for s in sys.argv[1:]:
            print(s, hole(s))
        return
    symbole = []
    for datei in LISTEN:
        for zeile in open(os.path.join(HIER, datei), encoding="utf-8"):
            t = zeile.split()
            if t and not t[0].startswith("#") and t[0].upper() not in symbole:
                symbole.append(t[0].upper())
    with concurrent.futures.ThreadPoolExecutor(3) as ex:
        erg = dict(zip(symbole, ex.map(hole, symbole)))
    da = [s for s in symbole if erg[s] is not None]
    print("%d von %d Titeln gelesen, %d mit Quartalstermin" % (len(da), len(symbole), sum("z" in (erg[s] or {}) for s in symbole)))
    print("  ohne Antwort:", " ".join(s for s in symbole if erg[s] is None) or "keine")
    if len(da) < MINDESTANTEIL * len(symbole):
        sys.exit("Zu wenige - die alte Datei bleibt stehen.")
    with open(ZIEL, "w", encoding="utf-8") as fh:
        json.dump({"stand": datetime.date.today().isoformat(), "titel": {s: erg[s] for s in da if erg[s]}},
                  fh, separators=(",", ":"))


if __name__ == "__main__":
    main()
