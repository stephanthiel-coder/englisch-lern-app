# Lizenzen der Daten

Der Programmcode dieser App ist ein privates Projekt. Die mitgelieferten Wortschatzdaten stammen teilweise aus freien Quellen:

| Datei | Quelle | Lizenz |
|---|---|---|
| `src/data/seed/*.json` | für diese App erstellt (KI-generiert, überarbeitet) | – |
| `public/data/cefr.json` – Stufen | CEFR-J Wordlist Version 1.5, compiled by Yukio Tono, Tokyo University of Foreign Studies (http://www.cefr-j.org), via Open Language Profiles | frei für Forschung und kommerzielle Nutzung mit Quellenangabe |
| `public/data/cefr.json` – Bedeutungen, Beispiele | Wiktionary (de.wiktionary.org), extrahiert von kaikki.org (wiktextract) | CC BY-SA 4.0 |
| `public/data/cefr.json` – Bedeutungen | Ding Wörterbuch Deutsch–Englisch 1.9, Frank Richter, TU Chemnitz (https://dict.tu-chemnitz.de) | GPL v2 oder neuer |
| `public/data/cefr.json` – Beispielsätze | Tatoeba (https://tatoeba.org) | CC BY 2.0 FR |

| `public/data/lexicon.json` | Wiktionary (CC BY-SA 4.0), Ding (GPL v2+), Tatoeba (CC BY 2.0 FR) – wie oben | wie die jeweilige Quelle |

`public/data/cefr.json` und `public/data/lexicon.json` werden von `tools/build_cefr.py` bzw. `tools/build_lexicon.py` erzeugt. `public/data/cefr.json` wird von `tools/build_cefr.py` aus diesen Quellen erzeugt und steht als abgeleitetes Werk unter denselben Bedingungen (Weitergabe unter CC BY-SA 4.0 bzw. GPL, mit Quellenangabe).
