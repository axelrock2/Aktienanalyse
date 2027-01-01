# Aktien-Cockpit

Persönliches Analyse-Dashboard für Einzelaktien weltweit (USA, Europa, Asien) –
gehostet kostenlos über GitHub Pages, ohne Server und ohne Konto.

**Funktionen**

- Blitzschnelle Suche über ~19.500 Titel (lokale Datenbank) + Online-Fallback für exotische Werte
- Favoriten per Klick, gespeichert nur im eigenen Browser (kein fest verdrahtetes Depot, keine Ladefehler durch defekte Ticker)
- Zwei Scores je Aktie: **Qualität/Bewertung** (Margen, Wachstum, Verschuldung, Cashflow, KGV) und **Timing/Momentum** (Trend, RSI, relative Stärke vs. Welt-Index, Volumen)
- Automatisch berechnete **Einstiegszone, Stop-Idee, Kursziele und Chance/Risiko-Verhältnis** aus Unterstützungen, Widerständen und gleitenden Durchschnitten
- Chart mit GD 50/200, Kennzahlenübersicht, Ampellogik
- Robuste Datenladung: mehrere Datenwege mit automatischem Failover, Wiederholversuchen und Zwischenspeicher
- **Analyse-Dossier** je Titel: 16-Phasen-Bericht mit echten Risikometriken (Sharpe, Sortino, VaR/CVaR, Beta, Max Drawdown), Faktor-Scores, Analystenkonsens, Katalysatoren und Schlagzeilen – jede Sektion transparent als *berechnet*, *abgerufen* oder *selbst zu beurteilen* gekennzeichnet, druckbar als PDF
- **Newsfeed „Markt & Wirtschaft"**: mehrmals täglich per GitHub Action serverseitig aus RSS-Feeds gesammelt (keine CORS-Proxys, unabhängig von der Kursquelle), mit Kategoriefiltern und automatischem Abgleich gegen die eigene Watchlist
- **Depot** auf Positionsbasis (Anteile + Ø-Einstandskurs, mit Live-Vorschau, Plausibilitätswarnung und Bearbeiten-Funktion) mit Wertkurve gegen den Welt-Index (gleiche Zahlungsströme), Ringdiagramm nach Position/Sektor/Land/Währung, Zonenstatus je Position sowie Export und Import als Sicherungsdatei – rein lokal, nie im Repository
- **Zonenband auf jeder Übersichtskarte**: Stop, Einstiegszone, Kurs und Zielbereich auf einen Blick, plus Abstand zur Zonenbasis und bis Ziel 1 – ohne zusätzlichen Ladevorgang
- **Aktualisieren-Knopf, Altersanzeige und optionaler Auto-Takt** (5/15/30 Min, nur bei sichtbarem Tab)
- **Anzeigewährung** umschaltbar (Original / EUR / USD) – reine Darstellungs-Umrechnung, alle Scores, Renditen und Risikomaße bleiben nachweislich unverändert; Pence-Notierung (GBp) wird korrekt behandelt
- Ticker-Datenbank aktualisiert sich wöchentlich per GitHub Action (`scripts/build_tickers.py`): Jedes Kürzel wird an der Kursquelle nachgeschlagen, eingestellte fallen heraus, fremde Namen werden berichtigt; ist die Kursquelle gestört, bleibt die alte Liste stehen

**Einrichtung:** siehe [ANLEITUNG.md](ANLEITUNG.md)

**Hinweis:** Reines Informationswerkzeug, keine Anlageberatung. Kursdaten i. d. R. 15 Minuten verzögert, ohne Gewähr.

- **ETFs** in der Suche (rund 3.300 handelbare Fonds, u. a. MSCI China, Core MSCI World, S&P 500), erkennbar am ETF-Kennzeichen
- **Euro-Kursanzeige** im Depot: Kurse direkt in der Anzeigewährung, Originalkurs als Zusatz

- **Bilanz-Scores im Dossier** (Piotroski, Altman-Z, DCF) aus SEC EDGAR, optional Alpha Vantage – via täglicher GitHub Action, schlüsselfrei
- **Fundamentaldaten** (KGV, PEG, Margen, ROE, Verschuldung, Beta, Analystenkursziel) täglich serverseitig geholt und als `data/fundamentals.json` ausgeliefert – im Browser ohne Netzwerkweg sofort verfügbar

- **Bewertungsmodell als .xlsx** je Titel (DCF, WACC, Multiplikatoren, Sensitivität) mit echten Formeln, öffnet in Numbers

## Aufbau

`index.html` (Grundgerüst) · `styles.css` (Aussehen) · `app.js` (Analyse, Suche, Dossier, Nachrichten) · `depot.js` (Depot) · `rundum.js` (alle Methoden nebeneinander) · `nischen.js` (Nischen) · `suche.js` (Themensuche)

## Woher die Daten kommen

Die Seite läuft ohne eigenen Server. Das schränkt ein, welche Quellen überhaupt
in Frage kommen – die folgende Aufteilung ist die Antwort darauf.

| Daten | Weg | Warum so |
|---|---|---|
| Kurse, Charts, Suche | Yahoo, im Browser über einen Zwischenweg | Yahoo sendet keine CORS-Kopfzeilen. Ein direkter Aufruf aus der Seite wird vom Browser verworfen, ein Zwischenweg ist deshalb Pflicht. |
| Bilanzdaten (Umsatz, Eigenkapital, Cashflow) | `data.sec.gov`, täglich per GitHub Action | Amtliche XBRL-Daten, schlüsselfrei, auch für 20-F-Einreicher wie SAP oder Toyota. |
| Jahresabschlüsse aller übrigen Titel | Yahoo `fundamentals-timeseries`, im Browser | Braucht im Gegensatz zu `quoteSummary` keinen Crumb und deckt Aktien weltweit ab. KGV, KBV und Renditen rechnet die Seite daraus selbst. |
| Marktkennzahlen der Watchlist (KGV, PEG, Beta, Kursziel) | stockanalysis.com, täglich per GitHub Action | Yahoos `quoteSummary` verlangt seit 2024 ein Cookie-und-Crumb-Paar. Über einen CORS-Zwischenweg ist das nicht erfüllbar; der Aufruf endet mit „Invalid Crumb". |

Gelesen wird die Seite mit **Scrapling** (`requirements.txt`) – und zwar entlang
der Tabellenstruktur, nicht per Textsuche. Der Unterschied ist nicht kosmetisch:
Begriffe wie „Market Cap" oder „Revenue" stehen bei der Quelle auch in der
Navigation. Eine Textsuche trifft die zuerst und trägt still den falschen Wert
ein, während eine Zeile aus `<tr>` mit zwei `<td>` eindeutig ist. Nebenbei
liefert derselbe Durchgang fünf Kennzahlen mehr (P/FCF, EV/EBIT, Debt/EBITDA,
Insider- und Institutionenanteil).

Bewusst **ohne** das Extra `[fetchers]`: Das zöge curl_cffi und eine komplette
Browser-Engine nach. Beide Quellen antworten auf gewöhnliche Anfragen, der
Abruf läuft über die Standardbibliothek – das hält die tägliche Action leicht.
| Nachrichten | RSS, mehrmals täglich per GitHub Action (GitHub lässt viele Termine aus) | Unabhängig von der Kursquelle. |

**Zwischenwege für Kursdaten.** Die Liste steht in `app.js` unter `PROXIES`, der
erste erfolgreiche wird für die Sitzung gemerkt. Solche Gratisdienste
verschwinden erfahrungsgemäß ohne Vorwarnung – bei der letzten Prüfung
verlangte corsproxy.io einen bezahlten Tarif (HTTP 403), allorigins und codetabs
antworteten mit 502 bzw. 522. Wenn alle Wege scheitern, ist das der erste Ort
zum Nachsehen: ein weiterer Eintrag in `PROXIES` genügt, es braucht keine
Änderung an der Logik.

**Watchlist der Fundamentaldaten.** Welche Titel täglich geholt werden, steht in
`scripts/fundamentals_watchlist.txt` – eine Zeile je Ticker. Diese Liste liegt
bewusst getrennt vom Depot: sie ist öffentlich, das Depot bleibt lokal.

**Titel außerhalb der Watchlist.** Für sie holt die Seite die Kennzahlen beim
Öffnen live nach – dieselbe Quelle, nur über den Zwischenweg und in Textform
(rund 6 KB statt 200 KB HTML). Damit hat praktisch jeder Titel der Datenbank
einen Qualitäts-Score, nicht nur die sechzehn aus der Watchlist. Ergebnisse
werden zwölf Stunden zwischengespeichert; die Watchlist bleibt trotzdem
sinnvoll, weil ihre Titel ohne jede Wartezeit da sind.

**Kein Rückfall mehr auf Yahoos `quoteSummary`.** Der Baustein verlangt ein
Cookie-und-Crumb-Paar, das ein CORS-Zwischenweg nicht mitliefern kann – die
Antwort lautet ausnahmslos „Invalid Crumb". Er konnte also nie etwas beitragen,
kostete aber bei jedem nicht auffindbaren Titel zwei Hosts mal fünf
Zwischenwege an Wartezeit. Ohne ihn steht ein Fehlschlag nach unter einer
Sekunde fest statt nach einer Minute.

**Einzelne Käufe und Sparpläne.** Eine Depot-Position trägt entweder einen
Durchschnitt oder eine Liste `kaeufe` (`depotkauf.js`). Bestand, Einstand und
Haltebeginn werden daraus abgeleitet und mitgespeichert, ältere Sicherungen
bleiben lesbar. Ein laufender Sparplan trägt fällige Käufe beim Öffnen des
Depots selbst nach, zum Schlusskurs des Ausführungstags und ohne Gebühren.

**Depotblick (Konrad Kühl).** `berater.js` ordnet jede Position nach festen Regeln ein
(überprüfen, in der Einstiegszone, im Plan, nicht einzuordnen), benennt Klumpen im Depot und
sucht im Chancenraum Titel, die dazu passen. Keine Aufforderung zu Kauf oder Verkauf, kein
Sprachmodell, alles im Browser. Schwellen: `AK_CONFIG.berater`. Die Kursregeln hat
`scripts/konrad_befund.js` für jeden Monat seit 2011 nachgerechnet (`data/konrad_studie.json`):
Mit der Rendite haben sie nichts zu tun, mit dem Risiko schon. Im Abwärtstrend fiel der Kurs
öfter um 20 %, in der Zone seltener. Die Regeln samt Bilanz prüft `build_bilanz.js` ab
30.12.2026 laufend (`konrad`).

**Stresstest.** `stress.js` spielt das heutige Depot durch Finanzkrise, Corona-Crash,
Zinsjahr 2022 und Zollschock: heutige Anteile, am Vortag gekauft, samt Dividenden und
Wechselkursen. Für Titel, die es noch nicht gab, steht der Welt-Index; fehlt mehr als die
Hälfte, gibt es keine Zahl. Lange Reihen holt `loadChart(sym, "ab2008")` nach Datum, denn
bei `range=max` schickt Yahoo nur Monats- oder Quartalskurse.

**Depot-Vortrag.** `vortrag.js` erklärt das Depot in sechs Kapiteln (Überblick, Aufbau,
Risiko, Positionen, Verbesserungen, Schluss) und liest sie vor. Der Text folgt festen Regeln
und den Zahlen von Konrad, Risikobeitrag und Stresstest; kein Sprachmodell. Zu jedem Befund
rechnet er vor, was eine Änderung bewirken würde, etwa die Schwankung ohne Klumpen. Er fordert
nicht zu Kauf oder Verkauf auf. Gesprochen wird nur mit Stimmen auf dem Gerät
(`localService`): Online-Stimmen bekämen sonst den Text mit allen Beträgen. In der Mac-App
sprechen drei eigene Stimmen, siehe unten.

**Depot aus einem Bildschirmfoto.** `depotbild.js` lässt Qwen (Ollama auf diesem
Mac) die Positionsliste einer Broker-App abschreiben. Das Bild geht an keinen
Dienst im Netz und wird nicht gespeichert; einen Ausweg über Claude gibt es dort
absichtlich nicht. Jedes Bild wird zweimal in verschiedener Größe gelesen,
Abweichungen werden markiert. Einstand = Wert / (1 + Veränderung); fehlen die
Anteile im Bild, folgen sie aus Wert / Kurs und stehen mit „≈" da. Stehen sie im
Bild, dient der Kurs als Gegenprobe für den richtigen Titel. Namen werden ohne
Netz zugeordnet, Lücken der Datenbank füllt `BI_EXTRA`. Unsichere Zeilen sind
abgewählt, bestehende Positionen nie von selbst gelöscht. Fehlt eine auf
dem Bild, fragt die Seite, ob sie verkauft ist: ohne Vorauswahl, denn das Bild kann
nur einen Teil der Liste zeigen. Messung mit qwen3.5:9b an
fünf erfundenen Depotbildern (48 Zeilen): Fehler nur bei einem auf 380 Pixel
verkleinerten JPEG (2 von 12), nach Vergrößern keiner.

**Tägliche Plausibilitätsprüfung.** `scripts/pruefe_werte.js` rechnet nach jedem
Datenlauf den Rundum-Blick aller Titel der Listen und meldet unmögliche Werte und
Widersprüche zwischen SEC und Marktquelle. Bei einem Fund scheitert der Lauf
`pruefung.yml`, GitHub schickt dann eine Mail. Geprüfte Ausnahmen gehören in
`scripts/pruefung_bekannt.txt`. Kleine, plausibel aussehende Fehler findet sie nicht.

**Heller Modus.** Umschalter oben rechts, gemerkt in `ak.thema`. Alle Farben
stehen als Variablen am Anfang von `styles.css`, einmal dunkel und einmal unter
`:root[data-thema=hell]`. Diagramme lesen sie beim Zeichnen von dort.

**Sicherung.** `sicherung.js` erinnert nach 30 Tagen ohne Sicherung, sofern sich
seither etwas geändert hat. Die Datei enthält Depot, Favoriten, Kursmarken und
eigene Gewichte der Punktzahl. Vom Sparplan berechnete Käufe gelten nicht als
Änderung.

**Depot-Vergleich braucht ein Kaufdatum.** Der Vergleich gegen den Welt-Index
erscheint nur, wenn bei allen Positionen ein „gehalten seit" eingetragen ist.
Ohne dieses Datum ist der Haltezeitraum unbekannt – die eigene Rendite liefe
seit Einstand, die des Index über ein festes Fenster. Solche Zahlen lassen sich
nicht voneinander abziehen, deshalb steht dort ein Hinweis statt einer
Vergleichszahl. Mit Kaufdatum werden zwei Endbeträge verglichen: dein Depot
gegen dieselben Beträge zu denselben Zeitpunkten im Index.

**Zonen, Ziele und Stop in Tagesspannen.** Der Stop liegt **1,5 ATR** unter der
Zonenbasis, und als Ziel 1 zählt nur ein Widerstand, der weiter als **1 ATR**
über dem Kurs liegt – näher ist Tagesrauschen, kein Niveau. Zuvor stand der Stop
fest 4,5 % unter der Basis und Ziel 1 war der nächste Hochpunkt überhaupt. An 32
Titeln nachgemessen war beides untauglich: Der feste Stop entsprach je nach
Titel 0,69 bis 2,84 ATR, und weil das Ziel typisch näher lag als der Stop, kam
das Chance/Risiko-Verhältnis strukturell unter 1 heraus (Median 0,98) – obwohl
die Seite selbst 2:1 als Richtwert nennt. Jetzt: Median **1,67**.

**An 151 Titeln geeicht, nicht an 32.** Die Skalen des Chancenraums stützen sich
auf eine geschichtete Stichprobe über drei Größenklassen (45 Großunternehmen,
45 Mittel-, 52 Nebenwerte) und neun Börsen. Die erste Fassung beruhte auf 32
Großunternehmen – deren Chancen-Verteilung reicht deutlich weiter (90. Perzentil
28 %) als die des breiten Feldes (17,5 %); eine daran geeichte Skala hätte
kleinere Titel dauerhaft im unteren Bereich abgebildet. Der Korb enthält deshalb
jetzt auch Mittel- und Nebenwerte – ohne sie bliebe die Eichung folgenlos.

Bemerkenswert: Die Tagesspanne unterscheidet sich zwischen den Klassen kaum
(Median 2,17–2,75 %). Stop- und Rauschgrenze gelten deshalb unverändert für
alle; eine eigene Stopweite je Größe wäre nicht belegt.

**Aufgenommen wird nur, wessen Chance mindestens so groß ist wie sein Risiko**
(C/R ab 1,0). Das ersetzt die frühere Prozentschwelle auf der Chance, die
willkürlich war und die andere Hälfte der Rechnung ignorierte. Bewertet wird
entsprechend das Verhältnis (40 %) statt der Chance allein – die Korrelation der
beiden liegt bei 0,80, das Verhältnis trägt also eigene Information.

**Chance und Risiko ab derselben Stelle.** Beide werden ab der Mitte der
Einstiegszone gemessen, also ab dem Kurs, zu dem man kaufen würde. Vorher rechnete
die Chance ab dem aktuellen Kurs, das C/R aber ab der Zonenmitte – und beide
standen nebeneinander in derselben Zeile. **Chance ÷ Risiko = C/R** lässt sich
jetzt von Hand nachrechnen.

**Ziel 2 wird nicht mehr erfunden.** Es ist der nächste Widerstand über Ziel 1,
sonst das 52-Wochen-Hoch – gibt es keinen, bleibt es leer. Vorher stand dort
`max(52-Wochen-Hoch, Ziel 1 × 1,06)`: mal das eine, mal das andere, der Abstand
reichte von 6 bis 120 %.

**Analyse-Cockpit.** Ein Abschnitt in der Detailansicht, der vier Module aus
vier Arbeiten der Finanzforschung zeigt. Er rechnet beim Öffnen, nicht auf
Klick – die Rechnung dauert Millisekunden, nur die längere Kursreihe wird
nachgeladen.

| Modul | Quelle | Was dasteht |
|---|---|---|
| Risiko | Markowitz (1952) | Volatilität 1 J. und 3 J., maximaler Rückgang samt Erholungsdauer, Korrelation zur Benchmark |
| Marktrisiko | Sharpe (1964, 1966), Jensen (1968), Blume (1971) | Beta roh und nach Blume bereinigt, R², Eigenkapitalkosten, Jensens Alpha mit t-Statistik, Sharpe-Verhältnis |
| Momentum | Jegadeesh & Titman (1993) | 12-1, 6-1, 3 Monate, je Einheit Schwankung, relativ zur Benchmark, Umkehrrisiko über 36 Monate |
| Verhalten | Kahneman & Tversky (1979) | Hinweise statt Zahlen: Anker am 52-Wochen-Hoch, Lotterie-Profil, starke Kursreaktion |

Drei Entscheidungen, die den Unterschied zur üblichen Umsetzung ausmachen:

*Beta aus Monatsrenditen, nicht aus Tagesrenditen.* Und nur über Monate, die
beide Reihen haben. Zwei Börsen haben verschiedene Feiertage; wer zwei
Tagesreihen nur auf gleiche **Länge** zuschneidet, legt Dienstag auf Mittwoch
und misst die Zeitverschiebung als Marktrisiko mit. Über Monatsenden passiert
das nicht.

*Benchmark nach Heimatbörse.* Ein DAX-Titel wird am DAX gemessen, ein
Hongkonger am Hang Seng. Beta gegen den falschen Index misst vor allem
Wechselkurs und Zeitzone. Für 0700.HK steigt das R² gegen den Hang Seng auf
0,74 – gegen einen US-Index wäre es ein Bruchteil davon.

*Jede Schätzung bekommt ihre Unsicherheit mitgeliefert.* Neben dem Beta steht
das R² und bei Werten unter 0,20 der Hinweis, dass das Beta dort schlecht
bestimmt ist. Neben dem Alpha steht der Bereich, in dem es mit rund 95 %
Sicherheit liegt: Schließt er die Null ein (|t| unter 2), ist es nicht von Zufall
zu unterscheiden. Der einfache Standardfehler ist dafür richtig geeicht, und ein
auffälliges Alpha schrumpft danach deutlich (`scripts/alpha_befund.js`). Auf 13 Titeln über fünf Jahre erreicht das kein
einziger – was genau dem Befund von Carhart (1997) entspricht.

Der risikofreie Zins kommt aus `^TNX`, der 10-jährigen US-Staatsanleihe, über
dieselbe Kursquelle wie alles andere. Für Titel außerhalb des Dollarraums steht
ein Hinweis, dass Eigenkapitalkosten und Sharpe gegen den falschen Maßstab
gerechnet sind – Yahoo führt keine Bundesanleihe (geprüft: `DE10Y-DE.BD`,
`^GDBR10`, `DE10YT=RR` liefern alle leer).

**Alle Einstellungen stehen in `config.js`** – Zeiträume, Benchmarks,
Marktrisikoprämie, Schwellen. Die Schwellen der Verhaltens-Hinweise sind an
Messwerten abgelesen, nicht gesetzt: Die ursprünglich eingetragene Schwelle
„größter Tagesgewinn über 10 Prozent" hat auf keinem einzigen Titel ausgelöst.
`node scripts/cockpit_pruefung.js` rechnet die Module an 13 Titeln über fünf
Börsen durch, prüft die Ergebnisse auf Plausibilität und meldet jede Schwelle,
die nie oder immer auslöst.

Was das Cockpit **nicht** tut: Es vergibt keinen Punktestand und keine
Rangfolge. Momentum- und Faktoreffekte sind Durchschnitte über viele Aktien;
auf einen einzelnen Titel angewandt sind sie eine Einordnung, keine Prognose.
Das steht an jeder Kennzahl.

**Bewertung im Cockpit (Campbell & Shiller 1988).** Neben dem laufenden KGV steht das
zyklusbereinigte: Marktwert geteilt durch den Zehnjahresschnitt des
inflationsbereinigten Gewinns. Shiller (1981) hatte gezeigt, dass Kurse weit
stärker schwanken, als die späteren Dividenden rechtfertigen; ein KGV auf dem letzten
Jahresgewinn misst deshalb vor allem, wo im Konjunkturzyklus dieser Gewinn
stand. Bei Nvidia liegt das laufende KGV bei 20,6 und das zyklusbereinigte bei
153,8 — derselbe Titel, je nach Maßstab billig oder sehr teuer.

Gerechnet wird auf **Gesamtgewinn und Marktwert, nicht je Aktie**. Grund ist der
Aktiensplit: Nvidia teilte 2024 im Verhältnis 10:1, der Gewinn je Aktie fiel
dadurch von 12,08 auf 2,98, ohne dass sich am Unternehmen etwas geändert hätte.
Ein Mittelwert über solche Zahlen wäre wertlos. Die Inflationsbereinigung nutzt
den US-Verbraucherpreisindex der FRED, serverseitig geholt — die FRED setzt
keinen CORS-Kopf, aus dem Browser wäre die Datei nicht erreichbar.

**Piotroski F-Score, jetzt mit allen neun Kriterien.** Bisher waren es sieben,
und zwei davon stimmten nicht:

- Kriterium 3 verglich den *Nettogewinn* mit dem Vorjahr statt der
  Gesamtkapitalrendite. Wer seine Bilanz schneller ausweitet als den Gewinn,
  steigert den Gewinn und senkt die Rendite — das Kriterium sagte dann das
  Gegenteil dessen, was Piotroski prüft.
- Die Kriterien 6 (Current Ratio) und 7 (Verwässerung) fehlten ganz, weil die
  nötigen Reihen nie mitgeschrieben wurden. Der Score konnte über sieben Punkte
  nicht hinaus, und „7 / 7" las sich wie „7 / 9".

Das Dossier zeigt jetzt die Checkliste mit beiden Jahreswerten je Kriterium.
Kriterien, die die Datenlage nicht trägt, bleiben offen und zählen weder als
erfüllt noch als verfehlt — bei Banken sind das regelmäßig Current Ratio und
Bruttomarge, weil ihre Bilanz diese Posten nicht kennt. Die Verwässerung bleibt
offen, wenn sich die Aktienzahl um mehr als die Hälfte ändert: Dann ist ein
Split die wahrscheinlichere Erklärung als eine Emission dieser Größe.

**Ein Fehler in der Bilanzreihe, der alles darunter betraf.** Ein 10-K enthält
für Stromgrößen wie Gewinn oder Cashflow nicht nur das Jahr, sondern auch das
vierte Quartal — beide enden am selben Bilanzstichtag. Die bisherige Regel
„spätestes Enddatum gewinnt" griff deshalb je nach Reihenfolge das Quartal ab.
Für Microsoft stand so im Jahr 2017 ein Gewinn von **minus 6,3 Milliarden**
statt der tatsächlichen 21,2, und dieser Wert ging in den Piotroski-Vergleich
ein. Jetzt zählt bei Stromgrößen die Periodenlänge: zwischen 300 und 400 Tagen,
sonst ist es kein Jahreswert. Bei Neuausweisung gilt der zuletzt eingereichte
Stand, nicht die ursprüngliche Meldung.

**Das Vergleichsuniversum ist gewachsen: 16 → 74 Titel.** Die Fundamentalliste
umfasst jetzt alle Titel aus `scripts/chancen_watchlist.txt`, die bei der SEC
einreichen (67), plus sieben ADR-Notierungen. Die 41 nicht-US-Titel des Korbs
können nicht dabei sein — ohne SEC-Einreichung gibt es keine Mehrjahresbilanz
und damit weder F-Score noch CAPE. Der Lauf dauert dadurch rund drei Minuten
statt einer; `data/fundamentals.json` wächst auf etwa 257 KB, über HTTPS
gepackt rund 67 KB.

Neu ist auch eine Prüfung auf zu dünne Registranten: Die Tickerliste der SEC
zeigt bei Umstrukturierungen auf den neuen Registranten, der noch kaum etwas
eingereicht hat. `XOM` verweist so auf „ExxonMobil Holdings Corporation" mit
vier bis acht Fakten je Kennzahl. Solche Einträge sehen aus wie Daten und
enthalten keine — sie werden jetzt verworfen. Bei 16 Titeln fällt so etwas auf,
bei 74 nicht mehr.

**Faktorprofil (Fama & French 1993/2015).** Vier Perzentilränge im eigenen
Vergleichskorb: Größe, Wert, Profitabilität, Investition — gerechnet aus
`data/fundamentals.json`, also aus der Datei, die die Seite ohnehin lädt. Kein
zusätzlicher Abruf, und das Universum ist genau die Menge, über die die
Startseite spricht.

Jeder Faktor hat **seine eigene Vergleichszahl**. Nicht jeder Titel meldet jede
Größe: Banken weisen keinen Bruttogewinn aus, ohne Marktwert gibt es weder
Größe noch Wert. Ein gemeinsames „n = 74" wäre für einzelne Zeilen schlicht
falsch. Unter 20 Vergleichstiteln bleibt ein Rang leer statt eine Zahl ohne
Trennschärfe zu zeigen.

Bei der Investition ist die Leserichtung umgekehrt: Dort war historisch der
**niedrige** Rang die ertragreichere Seite (verhalten wachsende Unternehmen,
CMA). Das steht im Tooltip, weil es sonst garantiert falsch gelesen wird.

**Halten die Studien?** `scripts/studien_befund.py` rechnet ihre Kernergebnisse
mit den Daten von Kenneth French und Robert Shiller nach, im Zeitraum der Studie
und danach (USA, % pro Monat):

| Studie | veröffentlicht | nachgerechnet | danach |
|---|---|---|---|
| Fama & French 1993, Größe | 0,27 | 0,26 | 0,02 (ab 1994) |
| Fama & French 1993, Wert | 0,40 | 0,38 | 0,16 (ab 1994) |
| Carhart 1997, Momentum | 0,82 | 0,85 | 0,35 (ab 1994) |
| Fama & French 2015, Profitabilität | 0,25 | 0,27 | 0,16 (ab 2016) |
| Fama & French 2015, Investition | 0,33 | 0,32 | 0,04 (ab 2016) |

Keiner der US-Werte in der letzten Spalte ist sicher von null zu unterscheiden.
In Europa hielten sich Momentum (0,84), Wert (0,37) und Profitabilität (0,27).

Was sich nur mit allen Einzelaktien prüfen lässt, stammt aus der offenen Sammlung
[Open Source Asset Pricing](https://www.openassetpricing.com) (Chen & Zimmermann
2022, CC BY 4.0). Sie baut die Portfolios der Studien nach und enthält auch
verschwundene Firmen. In Klammern der t-Wert, ab etwa 2 gilt ein Wert als gesichert:

| Studie | veröffentlicht | nachgebaut | danach |
|---|---|---|---|
| Jegadeesh & Titman 1993, Momentum | 1,31 | 1,28 (4,3) | 0,90 (2,0, ab 1994) |
| Piotroski 2000, Bilanz | 1,96 | 1,05 (3,7) | 0,56 (1,1, ab 2001) |
| George & Hwang 2004, 52-Wochen-Hoch | 0,45 | 0,42 (1,6) | 0,25 (0,8, ab 2005) |
| Bali, Cakici & Whitelaw 2011, größter Tagesgewinn | 1,03 | 0,85 (2,6) | 0,10 (0,2, ab 2012) |

Der eigene Korb taugt für diese Frage nicht: Er enthält nur Titel, die es heute
noch gibt. Versuchsweise gemessen, schnitten Lotterie-Titel darin besser ab statt
schlechter.

**Faktor-Regression (Carhart 1997).** Die monatlichen Überschussrenditen der
letzten fünf Jahre auf die Faktorrenditen regressiert — Markt, Größe, Wert und
Momentum. Die Frage ist Carharts eigene: Bleibt nach Abzug bekannter Faktoren
noch etwas übrig?

Über dreizehn Titel aus fünf Regionen erreichen zwei ein gesichertes Alpha
(NVDA +36,3 % p. a. bei t = 2,5; PLTR +80,0 % bei t = 2,6). Bei den übrigen elf
ist das Alpha nicht von null zu unterscheiden — auch dort, wo es groß aussieht:
MSTR +55,9 % bei t = 1,3. Genau deshalb steht neben jeder Zahl ihre
t-Statistik, und Ladungen ohne gesicherte Statistik sind zurückgenommen
dargestellt.

Das Fünffaktorenmodell wird mitgerechnet, aber nur gezeigt, wenn
Profitabilität und Investition beim jeweiligen Titel wirklich etwas beitragen.
Bei Toyota hebt es das bereinigte R² von 0,22 auf 0,48, bei Apple senkt es
dieses von 0,51 auf 0,49 — zusätzliche Regressoren erklären nicht automatisch
mehr.

**Die Faktordaten kommen aus der Kenneth French Data Library**, über eine eigene
GitHub Action (`scripts/build_faktoren.py`, wöchentlich). Aus dem Browser sind
sie nicht erreichbar: Die Dateien liegen als ZIP, und der Server setzt keinen
CORS-Kopf. Vier Regionen — USA, Europa, Japan, Asien-Pazifik ohne Japan —, je
240 Monate, zusammen 58 KB roh und rund 13 KB gepackt. Kanadische und
lateinamerikanische Notierungen bekommen keine Regression, weil es für sie
keine passende Reihe gibt; das steht dann dort statt einer Regression gegen den
falschen Markt.

Beim Einlesen der Dateien ist eine Falle eingebaut: Auf die Monatszeilen folgen
in derselben Datei **dieselben Daten als Jahreswerte**. Wer nur prüft, ob eine
Zeile mit Ziffern beginnt, liest sie als Monate mit und verschiebt die ganze
Reihe.

**Zur Versionsnummer hinter jeder Datei.** `index.html` hängt an jede eigene
Datei ein `?v=…`. Das ist kein Schmuck, sondern der einzige Hebel gegen den
Cache: Dieselbe Adresse liefert dieselbe Antwort, auch wenn die Datei auf dem
Server längst eine andere ist. Wer `cockpit.js` ändert und `?v=2` stehen lässt,
liefert Besuchern die alte Fassung aus — und wenn zwei Dateien
zusammengehören, auch eine unmögliche Mischung aus alt und neu.

Das ist beim Ausliefern des Cockpits passiert: Fünf Phasen änderten
`config.js`, die Nummer blieb bei `v=1`. Nach dem Mergen lieferte
`config.js?v=1` aus dem Cache noch die Fassung der ersten Phase (5819 Bytes,
ohne den Score-Abschnitt), während auf dem Server 9294 Bytes lagen —
`AK_CONFIG.score` war undefiniert und der ganze Cockpit-Abschnitt fiel aus.
**Jede geänderte Datei bekommt eine neue Nummer, im selben Commit.**

**Gesamt-Score — mit seiner eigenen Rückmessung.** Ganz oben im Cockpit steht
eine Zahl von 0 bis 100 aus fünf Bausteinen: Momentum, Ruhe (wenig Schwankung),
Bilanzqualität, Bewertung und Profitabilität. Ein Klick klappt die Gewichtung
auf — mit Schiebereglern, dem Beitrag jedes Bausteins und einem Knopf zurück
auf die Standardwerte. Änderungen bleiben im Browser.

Fehlende Bausteine zählen **nicht als null**, sondern fallen aus der Rechnung;
über den Rest wird neu normiert. Der Unterschied ist nicht akademisch: Ein
Titel ohne Bilanzdaten bekäme sonst allein dafür eine schlechte Note. Unter
drei vorhandenen Bausteinen gibt es gar keinen Score — aus zwei von fünf eine
Gesamtnote zu bilden hieße, drei Lücken als Zustimmung zu lesen.

**Und darunter steht, was der Score wert ist.** `scripts/score_befund.js`
rechnet nach dem Verfahren von Jegadeesh & Titman: Monat für Monat alle Titel
nach Score sortieren, oberstes gegen unterstes Fünftel, Rendite des
Folgemonats. Über 103 monatliche Stichtage und zehn Jahre:

| | Ø Folgemonat |
|---|---|
| oberstes Fünftel | +1,10 % |
| unterstes Fünftel | +1,13 % |
| **Spanne** | **−0,02 %** (95 %: −1,31 % bis +1,31 %) |

**Das Band schließt die Null ein.** Als Rangfolge sagt der Score in diesem Korb
nichts voraus. Als Zusammenfassung der Bausteine bleibt er brauchbar — solange
ihn niemand für eine Prognose hält. Genau das steht in der Anzeige unter der
Zahl, nicht in einer Fußnote.

Drei Einschränkungen, die dazugehören und die das Skript selbst ausgibt:
Geprüft sind nur Momentum und Ruhe, weil nur sie sich zu jedem historischen
Zeitpunkt aus den damals vorliegenden Kursen rechnen lassen — Piotroski, CAPE
und Faktorprofil kennen nur den heutigen Stand, sie auf die Vergangenheit
anzuwenden wäre ein Blick in die eigenen Karten. Der Korb ist heute
zusammengestellt, verschwundene Titel fehlen darin (Überlebensverzerrung). Und
Gebühren sind nicht abgezogen.

**Sind die Gewichte richtig?** `scripts/gewicht_befund.py` prüft sie an US-Daten
seit 1972, samt verschwundener Firmen. Je Baustein steht eine Studienreihe, gutes
minus schlechtes Fünftel, hier ab 2000 in % pro Monat:

| Baustein | Gewicht | Spanne (t) | um das Marktrisiko bereinigt (t) |
|---|---|---|---|
| Momentum | 25 % | 0,16 (0,4) | 0,56 (1,5) |
| Ruhe | 15 % | 0,22 (0,5) | 0,90 (2,6) |
| Bilanzqualität | 25 % | 0,56 (1,1) | 0,83 (1,7) |
| Bewertung | 20 % | 0,19 (0,8) | 0,10 (0,4) |
| Profitabilität | 15 % | 0,57 (2,7) | 0,61 (2,9) |
| **Mischung** | | **0,33 (1,5)** | **0,59 (2,9)** |

Vier andere Gewichtungen wurden nur aus früheren Jahren bestimmt und danach
geprüft, mit sieben Trennjahren von 1985 bis 2015. Die Regel stand vorher fest:
Geändert wird nur, was die heutigen Gewichte gesichert schlägt. „Gleiches Risiko
je Baustein" und „rechnerisch optimal" lagen jedes Mal vorn, die strengere
Schwelle für mehrere Versuche nahm aber nur die erste, und nur ab 2015. Die Gewichte blieben deshalb. Die Tabelle
selbst als Vorlage zu nehmen wäre ein Fehler: Vor 2000 lag Momentum weit vorn
und Profitabilität hinten, danach umgekehrt. Ab 2010 allein ist auch der bereinigte
Wert der Mischung (0,36; t = 1,6) nicht mehr gesichert.

Grenzen: Die Mischung nähert den Score nur an, die Reihe zur Bilanzqualität
umfasst nur günstig bewertete Aktien, Kosten fehlen, und es sind nur US-Titel.

Beim Schreiben des Rückrechners lief der erste Durchgang ins Leere („zu wenige
Stichtage"): Yahoo meldet je Börse die Eröffnungszeit in UTC — Hongkong 01:30,
New York 14:30. Rohe Zeitstempel treffen sich über Börsen hinweg deshalb nie.
Der Querschnitt wird jetzt über das Kalenderdatum gebildet.

**Risikobeitrag im Depot (Markowitz 1952).** Die Depotansicht zeigt, was
Markowitz' Satz eigentlich besagt: Risiko addiert sich nicht. Drei Zahlen oben —
Depot-Volatilität, gewichtete Summe der Einzelrisiken, Differenz als
Diversifikationsgewinn — und darunter je Position, wie viel sie zur Schwankung
des **Gesamtdepots** beiträgt.

Das ist nicht ihr Gewicht und auch nicht ihre eigene Volatilität, sondern
w·(Σw)/σ. Diese Beiträge summieren sich exakt auf 100 % (Euler-Zerlegung,
im Prüfskript auf zwölf Nachkommastellen nachgerechnet). An einem Beispiel aus
sechs Positionen:

| Position | Gewicht | Vola | Risikoanteil | Überhang | zum Rest |
|---|---|---|---|---|---|
| NVDA | 26,4 % | 38 % | **58,8 %** | +32,4 Pp | 0,05 |
| KO | 21,0 % | 17 % | 3,3 % | −17,6 Pp | −0,15 |

NVIDIA wiegt ein Viertel und trägt knapp sechzig Prozent des Risikos. Coca-Cola
wiegt ein Fünftel und trägt drei Prozent — weil es wenig schwankt *und* mit
−0,15 gegen den Rest läuft. Das Depot schwankt dadurch 49,5 % weniger als die
gewichtete Summe seiner Teile.

Dazu die Korrelationsmatrix als Farbfeld (rot läuft mit, türkis läuft gegen).
Ab 15 Positionen bleibt sie aus — hundert Zellen sind keine Übersicht; die
Spalte „zum Rest" sagt dasselbe je Position.

Die Kovarianz entsteht aus gemeinsamen Monatsrenditen, aus demselben Grund wie
beim Beta: Positionen aus verschiedenen Zeitzonen haben verschiedene
Handelstage. Und ein Vorbehalt steht dabei: **Korrelationen steigen in Krisen**,
also genau dann, wenn man die Streuung bräuchte.

**Momentum im Querschnitt.** Jegadeesh & Titman (1993) haben den Effekt über
die *Rangfolge* vieler Aktien gefunden, nicht am einzelnen Titel — „+25 % in
zwölf Monaten" sagt ohne Vergleichsmenge nicht, ob das viel ist. Der
Momentum-Abschnitt zeigt deshalb jetzt den Perzentilrang im Korb.

Die Werte entstehen in `scripts/build_mover.js`, also im selben täglichen Lauf,
der das Laufband der Startseite füllt: Die Kurse des Korbs werden dort ohnehin
geholt, der Abrufzeitraum wächst von einem Monat auf zwei Jahre. Ergebnis ist
`data/quer.json` — nur Symbol, zwei Momentum-Fenster und die Schwankung, damit
die Datei klein bleibt. Titel außerhalb des Korbs bekommen keinen Rang, und das
steht dann dort.

**Der Euro-Zins ist da.** Die EZB liefert die Rendite der Bundesanleihe
(3,42 % im Oktober 2026); dieselbe Action holt sie mit. Für Euro-Titel rechnet
das Cockpit jetzt damit statt mit dem US-Zins — der Hinweis aus Phase 1
erscheint nur noch für Währungen, für die weiterhin keine Reihe vorliegt.


**Elliott-Wellen.** Ein eigener Abschnitt in der Detailansicht („Elliott-Wellen
bestimmen"). Die Analyse läuft **ausschließlich auf Klick** – nie beim Laden,
nie beim Tickerwechsel. Beim Wechsel wird ein vorhandenes Ergebnis verworfen und
der Abschnitt zurückgesetzt.

*Umkehrpunkte.* Nicht per ZigZag, sondern nach dem Muster von Bry & Boschan
(1971) in der Fassung von Pagan & Sossounov (2003): Kandidat ist, wer im Fenster
±w Tage Höchst- oder Tiefstwert ist; danach wird Abwechslung erzwungen und nach
Phasendauer, Amplitude und Zykluslänge zensiert. Der ZigZag kannte nur die
Amplitude – dabei entstehen Zählungen, die in der Amplitude sauber sind und in
der Zeit Unsinn.

Die Amplitudenschwelle steht in Einheiten der Zufallsbewegung: σ·√h, wobei σ die
Tagesstreuung der Log-Renditen ist und h der Bezugshorizont. Gesucht wird auf
vier Ebenen – 21, 42, 63 und 126 Handelstage. Größere Grade passen nicht ins
Fenster: Die Seite lädt zwei Jahre Tagesdaten, und auf Ebene 126 braucht ein
vollständiger Impuls bereits rund 250 Handelstage.

*Auswahl.* Aktuelle Zählungen vor historischen, größerer Grad vor kleinerem,
längere vor kürzerer. Das ist eine Darstellungsentscheidung und steht auch so
dabei. Ziele, Einstiegsbereich und Invalidierung gibt es **nur für eine aktuelle
Zählung** – der letzte Punkt muss jünger sein als die halbe Horizontlänge.
Vorher entschied darüber ein p-Wert, und die beste Zählung endete im Median 775
Handelstage vor dem rechten Rand: Sie beschrieb Vergangenes und bekam trotzdem
einen Einstiegsbereich.

*Die Ampel bewertet die Eindeutigkeit, nicht die Treffsicherheit.* Rot heißt:
keine aktuelle Lesart. Gelb: es gibt eine, aber sie ist nicht die einzige –
mehrere Ebenen, widersprüchliche Richtungen, ein unbestätigter letzter Punkt
oder eine Regel, die nur knapp hält. Grün: genau eine aktuelle Lesart, letzter
Punkt bestätigt, alle drei harten Regeln mit Abstand erfüllt.

*Warum kein Signifikanztest mehr.* Die vorige Fassung prüfte jede Zählung gegen
999 Surrogatreihen und zeigte einen p-Wert. Gemessen an 107 Titeln über zehn
Jahre trägt die geprüfte Kennzahl nichts:

- Die Wellenverhältnisse echter Kurse sind von denen auf Surrogatreihen nicht zu
  unterscheiden – Kolmogorov-Smirnov höchstens 1,17 gegen einen kritischen Wert
  von 1,36. Der Grund ist strukturell: Wer Abwechslung, R1, R2 und R3 verlangt,
  erzwingt Verhältnisse nahe den Fibonacci-Werten, im Rauschen genauso. Der
  Median von Welle 2 / Welle 1 liegt auf Zufallsreihen bei 0,60.
- Ein Klassifikator über alle Verhältnisse erreicht 0,588 auf den Lerndaten und
  0,466 auf ungesehenen Titeln – schlechter als der Münzwurf. Der Vorsprung auf
  den Lerndaten ist reine Anpassung.
- Die Rendite der folgenden 20 Handelstage nach einer aktuellen Zählung liegt
  zwischen −0,09 und 0,00 Standardabweichungen – in **allen vier** Lagen gleich
  gerichtet, auch in denen, die sich widersprechen müssten, und in dreien
  schließt das 95-%-Band die Null ein. Ohne Kontrolle auf die Vorbewegung sah es
  nach einem sauberen Richtungsmuster aus (−0,123 / +0,039 / −0,044 / +0,106);
  das war der Rückschlag auf die zurückliegende Bewegung, nicht die Zählung.

Ein Test ohne Trennschärfe liefert gleichverteilte p-Werte und vergibt in fünf
Prozent der Fälle ein grünes Licht ohne Inhalt – das ist schädlicher als kein
Test. Nachrechenbar mit `node scripts/elliott_befund.js`; das Skript lädt den
ausgelieferten Rechenteil aus `elliott.js` und misst ihn, nicht eine
Nacherzählung davon.

*Was bleibt.* Die Zählung selbst als nachvollziehbare Konstruktion, der
Spielraum jeder harten Regel, die Fibonacci-Leiter als Zeichenhilfe und – das
eigentlich Nützliche – die **Invalidierung**: der Preis, ab dem die Zählung
nicht mehr auslegbar, sondern widerlegt ist. Der gilt ohne Statistik.

Zur Fibonacci-Leiter gehört ein Vorbehalt: Tsinaslanidis, Guijarro und
Voukelatos (2022, *Expert Systems with Applications* 187) finden über drei
Aktienmärkte, dass Kurse an Fibonacci-Zonen nicht häufiger drehen als an zufällig
gesetzten, und dass die Trefferquote mit der Breite der Zone steigt. Deshalb steht bei jeder Zone ihre
Breite dabei.

**Findet sich keine regelkonforme Zählung, wird das gesagt** – mit Grund, und
ohne Zonen.

Auf Wunsch lässt sich eine Zählung speichern (`localStorage`, nur dieser
Browser). Beim nächsten Aufruf wird sie **angeboten**, nicht automatisch
angewendet. Einträge aus einer älteren Fassung werden verworfen statt gezeigt –
sie enthalten einen p-Wert aus einem Test, den es nicht mehr gibt.

Elliott-Wellen sind Auslegung, keine Messung – der Abschnitt sagt das selbst,
und sagt seit dieser Fassung auch, wie viel die Auslegung wert ist.

**Kennzahl-Erklärungen.** Neben Größen, die Erklärung vertragen, steht ein
kleines **i**. Beim Überfahren mit der Maus erscheint ein Kästchen mit einer
kurzen Erklärung, beim Wegbewegen verschwindet es; ein Klick hält es fest –
für Fingerbedienung und Tastatur, wo es kein Überfahren gibt. Escape schließt.

Das Glossar umfasst 47 Einträge (C/R, RSI, Sharpe, Sortino, VaR, CVaR, Beta,
Drawdown, KGV, PEG, KBV, EV/EBITDA, Altman Z, Piotroski, DCF-Wert und weitere).
Jeder Text sagt, **was** die Zahl misst und **wie** man sie liest – samt der
üblichen Fallstricke, etwa dass ein hohes ROE auch von hoher Verschuldung
kommen kann. Selbsterklärendes wie „Sektor" bleibt bewusst ohne i.

Neue Kennzahlen bekommen ihr i automatisch: `INFO` trägt die Texte,
`INFO_LABELS` ordnet Beschriftungen zu, und `dsRow()` hängt das Symbol selbst
an – ohne Änderung an den Aufrufstellen.

**Chancenraum.** Ein eigener Abschnitt sammelt Titel, deren Kurs nahe an seine
Zonenbasis zurückgekommen ist und die noch Luft bis Ziel 1 haben. Er füllt sich
selbst: `scripts/build_chancen.py` rechnet werktags den Korb aus
`scripts/chancen_watchlist.txt` durch und legt das Ergebnis als
`data/chancen.json` ab – im Browser ist damit kein einziger Kursabruf nötig.

Zur Einordnung: Die Zonenbasis ist die nächste Unterstützung *unterhalb* des
Kurses und wandert mit ihm mit. Ein Titel kann deshalb nie unter seiner eigenen
Einstiegszone stehen – gemessen wird der **Abstand** dorthin, nicht „über oder
unter". Drei Lagen: **In der Zone** (bis 3,5 % über der Basis), **Nahe** (bis
8 %), **Umfeld** (bis 20 %). Weiter entfernt kommt nichts hinein, ebenso wenig
Titel mit unter 5 % Luft bis Ziel 1. Die Bewertung gewichtet Nähe zur Basis mit
60 % und Luft bis Ziel mit 40 %.

**Gestaltung.** Farbe hat eine feste Bedeutung: Türkis ist die Einstiegszone,
Grün und Rot sind Gewinn und Verlust, Weiß ist alles Gewählte und Drückbare. Die
Werte stehen als Variablen am Anfang von `styles.css`; die Diagramme lesen sie
von dort. Es gibt nur eine Schrift (Archivo), betont wird über Stärke und Breite.

Oben auf der Übersicht steht der **Horizont** (`buehne.js`): alle Favoriten auf
einer gemeinsamen Nulllinie, dem Kurs zu Beginn des Zeitraums. Die Schlagzeile
wird aus denselben Zahlen gebildet und geht mit, wenn man in die Vergangenheit
fährt. Kein zusätzlicher Kursabruf: Es sind die Kurse der Karten.

**Eigene Kursdateien.** `scripts/build_kurse.js` legt werktags stündlich fünf
Jahre Tageskurse der verbreiteten Titel auf dem Zweig `kurse` ab: Korb,
Bilanzliste, Vergleichsindizes, Wechselkurse und die ETFs aus
`scripts/kurse_zusatz.txt`. Der Zweig besteht immer aus genau einem Commit. Die
Seite zeigt zuerst diese Dateien und holt den Live-Kurs der Favoriten danach im
Hintergrund. Fehlt ein Titel oder ist die Datei älter als vier Tage, läuft alles
wie zuvor über die Zwischenwege.

**Tagesüberblick.** `tagesblick.js` vergleicht den letzten Kurs mit den Zonen und
Marken, die am Handelstag davor galten. Quartals- und Dividendentermine kommen
aus `data/termine.json` (`scripts/build_termine.py`, täglich mit den
Fundamentaldaten); vom Datendienst geschätzte Termine heißen auch auf der Seite
geschätzt. `data/chancen.json` merkt sich in `zonen` zwei Tage und nennt in
`neu`, wer hinzugekommen ist.

**Ladeanzeige.** `fortschritt.js` zählt erledigte Abrufe, bei den großen Dateien
die empfangenen Daten. Innerhalb eines laufenden Abrufs wächst die Zahl nach der
üblichen Dauer, aber höchstens um 80 % dieses einen Schritts: Hängt ein Abruf,
bleibt auch die Zahl stehen. Bei Sprachmodellen steht „etwa“ davor.

**Trefferbilanz.** Unter dem Chancenraum steht, was aus seinen Plänen geworden
ist. `scripts/build_bilanz.js` läuft werktags über `.github/workflows/bilanz.yml`:

- `data/protokoll/plaene.json` hält jeden Plan mit Zeitpunkt, Kurs, Einstieg,
  Stop, Ziel 1 und Punkten fest. Es wird nur ergänzt, nie geändert. Die Pläne
  vom 25.08. bis 29.12.2026 stammen aus der Versionsgeschichte von
  `data/chancen.json`, also aus dem, was damals wirklich auf der Seite stand.
- `data/protokoll/JJJJ-MM-TT.json` hält einmal je Woche alle Einzelurteile des
  Rundum-Blicks für den Korb fest. Diese Reihe beginnt am 30.12.2026; frühere
  Urteile nachträglich zu berechnen hieße, mit heutigem Wissen zu rechnen.
- `data/bilanz.json` ist die Auswertung und wird bei jedem Lauf neu berechnet.

Der Maßstab ist nicht null, sondern jede andere Aktie des Korbs, am selben Tag
gekauft und mit gleich weiten Marken in Tagesspannen. In einem steigenden Markt
gewinnt fast jeder Plan; gemessen wird, was die Auswahl darüber hinaus bringt.
Die Unsicherheit entsteht durch Ziehen ganzer Kaufwochen, weil Pläne derselben
Woche gemeinsam laufen. Die genauen Regeln stehen im Kopf des Skripts. Nicht
enthalten sind Gebühren und Steuern. Der Korb wurde von Hand gewählt und besteht
aus heute bekannten Unternehmen, das Ergebnis gilt also nur für ihn.

**Trefferchance.** Links in der Liste steht, in wie vielen von 100 ähnlichen Fällen
Ziel 1 vor dem Stop kam (`treffer.js`). Bis Ende 2026 stand dort die Punktzahl aus
Nähe und Chance/Risiko. `scripts/punkte_befund.js` hat sie für jede Woche seit 2011
zurückgerechnet und fand keinen Nutzen: Pläne ab 90 Punkten liefen nicht nachweisbar
besser als andere. Die Trefferchance wurde an 2011 bis 2018 gelernt und traf 2019 bis
2026 auch bei fremden Firmen. Ergebnis: `data/punkte_studie.json`. Ob sie weiter
stimmt, prüft `build_bilanz.js` täglich an den mitgeschriebenen Plänen (`eichung`);
ein Urteil gibt es nach einem halben Jahr an Käufen, die je 60 Sitzungen Zeit hatten.

**Nach Kosten.** `kosten.js` zieht Gebühren, Kursspanne und Steuer von Chance und Risiko
ab; die Angaben macht der Nutzer, sie bleiben im Browser (`ak.kosten`). Ein Plan brachte seit
2011 im Schnitt 0,88 % vor Kosten (`ertrag` in `data/punkte_studie.json`), andere Aktien
in derselben Zeit 0,79 %.

Aus der Liste lässt sich jeder Titel per Klick zur Merkliste hinzufügen oder
direkt öffnen. Den Korb erweiterst du in `scripts/chancen_watchlist.txt` – eine
Zeile je Ticker, optional mit Klarnamen dahinter (`HON  Honeywell International`)
für Titel, die in der Ticker-Datenbank fehlen.

**Speicherplatz.** `data/chancen.json` trägt neben der Liste nur einen kurzen
Verlauf (Datum und Trefferzahl je Tag, keine Titeldaten), der bei jedem Lauf auf
**30 Tage** gekürzt wird; die Datei bleibt dadurch bei wenigen Kilobyte. Im
Browser werden zwischengespeicherte Kurse und Kennzahlen beim Start aufgeräumt,
sobald sie älter als **sieben Tage** sind – vorher wurde erst gelöscht, wenn der
Speicher volllief.

**Wann kein DCF gerechnet wird.** Für zwei Gruppen trägt eine Cashflow-Bewertung
methodisch nicht, dort erscheint statt einer Zahl eine Begründung:

- **Banken, Versicherer, Immobiliengesellschaften** – erkannt am SIC-Schlüssel der
  SEC (6000–6499, 6500–6599, 6798). Zins- und Kreditgeschäft ist dort operatives
  Geschäft, freier Cashflow sagt nichts. Bewusst nicht nach Sektorname: Visa steht
  in der Ticker-Datenbank unter „Financials", ist aber ein Zahlungsdienstleister
  mit ganz normalem Cashflow – der SIC-Schlüssel trennt sauber (JPMorgan 6021,
  Visa 7389).
- **Konzerne mit eigener Finanzsparte** (Toyota, VW) – erkannt daran, dass
  Zinsaufwand und ausgewiesene Schuld nicht zusammenpassen. Bei Toyota ergäbe sich
  ein impliziter Zinssatz von 15,5 %, weil der Großteil der Autobank-Schulden in
  kurzfristigen Posten steht und in der Bilanzzeile fehlt. Der Zinsaufwand voll
  zurückrechnen, aber nur die langfristige Schuld abziehen – das wäre einseitig.

**Cashflow vor Fremdkapitalkosten.** Der ausgewiesene freie Cashflow ist nach
Zinsen. Das Modell zinst mit dem WACC ab und zieht danach die Nettoverschuldung
ab; ohne Rückrechnung der Zinsen nach Steuern trüge die Schuld zweimal.

**Abzinsung zur Jahresmitte.** Cashflows fallen über das Jahr verteilt an, nicht
gebündelt am 31.12. Abgezinst wird deshalb über 0,5 / 1,5 / 2,5 Jahre.

**Woher die Zahlen im Bewertungsmodell kommen – und wie du sie prüfst.**
Die Mappe trennt Eingaben strikt vom Rechenweg: **blau** = Eingabe, **schwarz** =
Formel, **grün** = Verweis auf ein anderes Blatt, **gelb hinterlegt** = Annahme,
die du prüfen solltest. Jede abgeleitete Zelle ist eine echte Excel-Formel –
änderst du eine Annahme, rechnet alles neu.

Zwei eingebaute Kontrollen:

- Das Blatt **„Suche"** listet für jeden Eingabewert die Zielzelle, den genauen
  Fundort (Navigationspfad bei TradingView), das erwartete Format und einen
  Hinweis auf die häufigste Falle. Die letzte Spalte prüft sich selbst:
  `=IF(Annahmen!B5="";"→ fehlt";"ok")`.
- Die **Übersicht** zählt daraus zusammen: „Noch offen: N von 14 Werten."

**Währungsprobe.** Die SEC-Bilanz steht in der Berichtswährung des Konzerns, die
Kursdaten in der Währung der Notierung. Bei US-Unternehmen ist das dasselbe, bei
Auslandseinreichern nicht – Toyota berichtet in JPY, der Hinterlegungsschein
notiert in USD. Passt beides nicht zusammen, bleiben die Bilanzposten leer und
gelb statt in falscher Währung gefüllt zu werden.

**Zwei Grenzen, die man kennen sollte.**
Erstens deckt stockanalysis.com nicht jede Notierung ab; wo eine US-Notierung
existiert (z. B. `NVO` statt `NOVO-B.CO`), ist sie der zuverlässigere Eintrag.
Zweitens sind Kursziele währungsbehaftet: die Watchlist führt `SAP`, das ist der
US-Hinterlegungsschein in USD. Wer `SAP.DE` in Euro ansieht, bekommt deshalb
kein Kursziel angezeigt – lieber keine Zahl als eine aus der falschen Währung.
Verhältniszahlen wie KGV oder ROE sind davon nicht betroffen und gelten für
beide Notierungen.

## Themensuche, Nischen, Rundum-Blick

**Themensuche.** Ein Sprachmodell übersetzt die Beschreibung in Fachbegriffe und
Filter, der Browser durchsucht damit `data/suchindex.json` (BM25, rund 33.000
Aktien, ETFs und Fonds), danach prüft das Modell die besten Treffer. Es wählt nur
aus dieser Liste und kann keine Titel erfinden. Drei Betriebsarten:

- *Ohne KI*: festes Wörterbuch Deutsch–Englisch.
- *Qwen*: lokal über Ollama. Einmal `launchctl setenv OLLAMA_ORIGINS https://axelrock2.github.io`,
  Ollama neu starten, Seite in Chrome öffnen.
- *Claude*: eigener API-Schlüssel. Er steht nie im Repository, bleibt im Browser und
  geht nur an `api.anthropic.com`.

**Nischen.** `data/nischen.json` ist von Hand recherchiert: Tatsachen mit Quelle und
Datum, Absichten ausdrücklich als Deutung, dazu Gegenargumente. Die Datei erneuert
sich **nicht** von selbst; nach sechs Wochen weist die Seite darauf hin. Nur die
Kennzahlen (`nischen_markt.json`) entstehen werktags neu.

**Rundum-Blick.** Bis zu 28 Methoden je Titel mit „dafür / neutral / dagegen". Die
Schwellen (`RD_SCHWELLEN`) sind Faustregeln, keine gemessenen Signale. Eine Gesamtnote
gibt es absichtlich nicht. Der Börsenwert aus Kurs mal Aktienzahl wird gegen Yahoos
EV/EBITDA geprüft und verworfen, wenn er nicht passt (Hinterlegungsscheine, mehrere
Aktiengattungen).

Prüfen: `node scripts/formel_pruefung.js` (ohne Netz) und `node scripts/cockpit_pruefung.js`.

## Rechenregeln

Nach einer Prüfung aller Formeln im Dezember 2026 gilt durchgehend:

- **Tagesveränderung** gegen den Schluss des Vortags. Vorher stand dort der Kurs
  vom Beginn des abgerufenen Zeitraums (Apple: +34,5 % statt −0,55 %).
- **Renditen einschließlich Ausschüttungen**, bei der Aktie wie beim Vergleichsindex
  (ETF statt Kursindex). Chart, Zonen und Kursziele nutzen den gehandelten Kurs.
- **Eine Währung je Rechnung.** Bilanz und Börsenwert über den Faktor `fx` in
  `fundamentals.json`; Faktorregression in Dollar; Depot und Welt-Index in der
  Anzeigewährung. Fehlt der Wechselkurs, fehlt das Ergebnis.
- **Ein Geschäftsjahr je Vergleich.** Posten, die ein Unternehmen nicht mehr meldet,
  werden verworfen und unter `veraltet` genannt.
- **Zuordnung über den Firmennamen**, nicht durch Abschneiden des Börsenkürzels:
  `MRK.DE` ist die Merck KGaA, nicht Merck & Co.
- **Altman**: Z (1968) nur für Industrie, sonst Z″ (1995), für Finanzwerte keiner.
- **DCF**: freier Cashflow nach Investitionen und Vergütung in Aktien, WACC aus aktuellem Zins und Beta.
  Kein Wert bei Banken, fehlendem Zins oder unplausiblem Ergebnis. Dazu die
  Umkehrung: das Wachstum, das der Kurs voraussetzt. Grundlage der Regeln sind
  `scripts/basis_befund.py` (Ausgangsjahr) und `scripts/wachstum_befund.py` (Wachstum).

Prüfen: `node scripts/formel_pruefung.js` (ohne Netz) und `node scripts/cockpit_pruefung.js`.

## Mac-App

`mac/bauen.sh` baut „Aktien-Cockpit.app“ und legt sie in `~/Applications` ab. Nötig sind nur die
Command Line Tools (`xcode-select --install`) und ein Mac mit Apple-Chip ab macOS 14.

- Die App zeigt die veröffentlichte Seite. Änderungen an der Website erscheinen darin von selbst;
  neu bauen muss man nur, wenn sich etwas in `mac/` ändert.
- Kurse holt sie direkt bei Yahoo, ohne Zwischenweg, und erneuert sie jede Minute, solange das
  Fenster sichtbar ist. Yahoo-Kurse sind je nach Börse rund 15 Minuten verzögert.
- Den Depot-Vortrag lesen drei eigene Stimmen (Jonas, Konrad, Robin), ohne Netz: `mac/stimme.py`
  formt sie aus der freien neuronalen Stimme „Thorsten“. Dafür braucht es
  `python3 -m pip install --user piper-tts` und die Dateien `de_DE-thorsten-medium.onnx` und
  `.onnx.json` in `~/Library/Application Support/Aktien-Cockpit/stimme/`. Fehlt etwas davon,
  spricht die Systemstimme.
- Mit Ollama auf demselben Mac spricht sie ohne weitere Einrichtung.
- Die Brücke dafür (`window.akNativ`) nimmt nur Aufrufe der eigenen Seite an und lässt nur Yahoo
  sowie zwei Ollama-Befehle (Modelle auflisten, fragen) zu.
- Kursmarken (`marken.js`, zu setzen in der Detailansicht) meldet die App als Mitteilung, auch bei
  verdecktem Fenster; dann prüft sie alle fünf Minuten. Beendet meldet sie nichts, und Ausschläge
  zwischen zwei Abrufen entgehen ihr. Im Browser erscheint die Marke nur auf der Favoritenkarte.
- Favoriten, Marken und Depot liegen getrennt vom Browser. „Daten sichern“ und „Daten einlesen“ in der
  Seitenleiste übertragen alles.
- Zum Testen gegen einen lokalen Stand: `COCKPIT_URL=http://127.0.0.1:8765/` vor dem Programmaufruf.
