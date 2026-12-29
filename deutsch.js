/* Laender, Branchen und Boersenkuerzel stehen in den Quelldaten auf Englisch.
   Uebersetzt wird NUR bei der Anzeige: Suche, Filter und gespeicherte Depots
   arbeiten weiter mit den Originalwerten. Was hier fehlt, bleibt unveraendert. */
const DT = new Map(Object.entries({
  "Industrials": "Industrie", "Financials": "Finanzen", "Consumer Discretionary": "Zyklischer Konsum",
  "Information Technology": "Technologie", "Technology": "Technologie", "Health Care": "Gesundheit", "Healthcare": "Gesundheit",
  "Materials": "Grundstoffe", "Consumer Staples": "Basiskonsum", "Communication Services": "Kommunikation",
  "Communications": "Kommunikation", "Real Estate": "Immobilien", "Utilities": "Versorger", "Energy": "Energie",
  "Developed Markets": "Industrieländer", "Emerging Markets": "Schwellenländer", "Frontier Markets": "Grenzmärkte",
  "Large Cap": "Große Firmen", "Mid Cap": "Mittlere Firmen", "Small Cap": "Kleine Firmen", "Micro Cap": "Kleinstfirmen",
  "Large Blend": "Große Firmen", "Blend": "Mischung", "Value": "Substanzwerte", "Growth": "Wachstumswerte", "Factors": "Faktoren",
  "Equities": "Aktien", "Alternative": "Alternative Anlagen", "Alternatives": "Alternative Anlagen", "Trading": "Handelsprodukte",
  "Allocation": "Mischfonds", "Bonds": "Anleihen", "Fixed Income": "Anleihen", "Corporate Bonds": "Unternehmensanleihen",
  "Government Bonds": "Staatsanleihen", "Treasury Bonds": "US-Staatsanleihen", "Municipal Bonds": "Kommunalanleihen",
  "High Yield Bonds": "Hochzinsanleihen", "Investment Grade Bonds": "Anleihen guter Bonität",
  "Inflation-Protected Securities": "Inflationsgeschützte Anleihen", "Money Market Instruments": "Geldmarkt", "Cash": "Geldmarkt",
  "Commodities": "Rohstoffe", "Commodities Broad Basket": "Rohstoffkorb", "Derivatives": "Derivate", "Currencies": "Währungen",
  "Miscellaneous": "Sonstiges", "Sector": "Branchenfonds", "World": "Welt", "Europe": "Europa", "Asia": "Asien", "Pension Plans": "Altersvorsorge",
  "Capital Markets": "Kapitalmärkte", "Banks": "Banken", "Insurance": "Versicherungen", "Consumer Lending": "Verbraucherkredite",
  "Mortgage Finance": "Baufinanzierung", "Payments & Specialty Finance": "Zahlungen und Spezialfinanzierung",
  "Mining & Metals": "Bergbau und Metalle", "Biotechnology": "Biotechnologie", "Machinery": "Maschinenbau",
  "Oil, Gas & Fuels": "Öl, Gas und Brennstoffe", "Oilfield Services & Equipment": "Ölfeld-Ausrüster", "Chemicals": "Chemie",
  "Real Estate Development & Services": "Immobilienentwicklung", "Commercial Real Estate": "Gewerbeimmobilien",
  "Residential Real Estate": "Wohnimmobilien", "REITs": "Immobilienfirmen (REIT)", "Diversified REITs": "Gemischte REITs",
  "Retail REITs": "Einzelhandels-REITs", "Industrial REITs": "Logistik-REITs", "Residential REITs": "Wohn-REITs",
  "Specialty REITs": "Spezial-REITs", "Office REITs": "Büro-REITs", "Mortgage REITs": "Hypotheken-REITs",
  "Health Care REITs": "Gesundheits-REITs", "Hotel REITs": "Hotel-REITs",
  "Electronic Components & Instruments": "Elektronikbauteile", "Semiconductors & Chip Equipment": "Halbleiter",
  "Computers & Hardware": "Computer und Hardware", "IT Services": "IT-Dienste",
  "Networking & Communications Equipment": "Netzwerktechnik", "Internet Media & Services": "Internetdienste",
  "Hospitality & Leisure": "Gastgewerbe und Freizeit", "Leisure Products": "Freizeitartikel", "Entertainment": "Unterhaltung", "Media": "Medien",
  "Construction & Engineering": "Bau und Anlagenbau", "Building Products": "Bauprodukte", "Building Materials": "Baustoffe",
  "Food Products": "Lebensmittel", "Beverages": "Getränke", "Tobacco": "Tabak", "Household Products": "Haushaltsprodukte",
  "Household Durables": "Haushaltsgeräte und Hausbau", "Personal Care": "Körperpflege", "Grocery & Drug Retail": "Supermärkte und Drogerien",
  "Specialty Retail": "Fachhandel", "General & Online Retail": "Handel und Onlinehandel", "Apparel & Luxury Goods": "Mode und Luxus",
  "Consumer Services": "Verbraucherdienste", "Automobiles": "Autohersteller", "Auto Parts": "Autozulieferer",
  "Pharmaceuticals": "Pharma", "Medical Devices & Supplies": "Medizintechnik", "Health Care Providers": "Gesundheitsversorger",
  "Health Care Technology": "Gesundheits-IT", "Life Science Tools": "Laborausrüstung",
  "Fixed & Integrated Telecom": "Festnetz und Telekom", "Electrical Equipment": "Elektrotechnik",
  "Professional Services": "Beratung und Personal", "Commercial Services": "Unternehmensdienste", "Conglomerates": "Mischkonzerne",
  "Aerospace & Defense": "Luftfahrt und Rüstung", "Industrial Distribution & Rental": "Industriehandel und Vermietung",
  "Electric Utilities": "Stromversorger", "Multi-Utilities": "Mehrsparten-Versorger", "Gas Utilities": "Gasversorger",
  "Water Utilities": "Wasserversorger", "Power Producers & Renewables": "Stromerzeuger und Erneuerbare",
  "Shipping": "Schifffahrt", "Rail & Road Transport": "Bahn und Straße", "Freight & Logistics": "Fracht und Logistik",
  "Transport Infrastructure": "Verkehrsinfrastruktur", "Airlines": "Fluggesellschaften", "Paper & Wood Products": "Papier und Holz",
  "Packaging": "Verpackung", "United States": "USA", "United Kingdom": "Großbritannien", "Turkey": "Türkei", "Hong Kong": "Hongkong",
}));
/* Laendernamen kennt der Browser selbst in beiden Sprachen. */
try {
  const en = new Intl.DisplayNames(["en"], { type: "region" }), de = new Intl.DisplayNames(["de"], { type: "region" });
  const az = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
  for (const a of az) for (const b of az) {
    const e = en.of(a + b);
    if (e && e !== a + b && !DT.has(e)) DT.set(e, de.of(a + b));
  }
} catch (e) { /* alter Browser: Laender bleiben englisch */ }
const DT_BOERSE = { GER: "Xetra", FRA: "Frankfurt", STU: "Stuttgart", MUN: "München", BER: "Berlin", DUS: "Düsseldorf", HAM: "Hamburg", HAN: "Hannover",
  NYQ: "New York", NMS: "Nasdaq", NGM: "Nasdaq", NCM: "Nasdaq", ASE: "NYSE American", PCX: "NYSE Arca", PNK: "USA außerbörslich",
  LSE: "London", IOB: "London", PAR: "Paris", AMS: "Amsterdam", BRU: "Brüssel", LIS: "Lissabon", MIL: "Mailand", TLO: "Mailand", MCE: "Madrid",
  EBS: "Zürich", VIE: "Wien", STO: "Stockholm", OSL: "Oslo", CPH: "Kopenhagen", HEL: "Helsinki", ISE: "Dublin", ATH: "Athen", PRA: "Prag", BUD: "Budapest",
  IST: "Istanbul", MCX: "Moskau", JPX: "Tokio", HKG: "Hongkong", SHH: "Shanghai", SHZ: "Shenzhen", KSC: "Seoul", KLS: "Kuala Lumpur", SET: "Bangkok",
  TAI: "Taipeh", TWO: "Taipeh", SES: "Singapur", JKT: "Jakarta", ASX: "Sydney", NZE: "Wellington", NSE: "Indien NSE", BSE: "Mumbai",
  TOR: "Toronto", VAN: "Vancouver", MEX: "Mexiko", SAO: "São Paulo", BUE: "Buenos Aires", SGO: "Santiago", JNB: "Johannesburg", TLV: "Tel Aviv", SAU: "Riad" };
const dt = s => DT.get(s) || s || "";
const dtBoerse = s => DT_BOERSE[s] || s || "";
