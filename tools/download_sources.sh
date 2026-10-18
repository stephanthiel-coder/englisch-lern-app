#!/bin/sh
# Downloads the open data sources for tools/build_cefr.py into the given directory (default: ./raw-data).
# Usage: sh tools/download_sources.sh [dir] && python3 tools/build_cefr.py --raw [dir]
set -e
D="${1:-raw-data}"
mkdir -p "$D" && cd "$D"
curl -fsSL -o cefrj.csv https://raw.githubusercontent.com/openlanguageprofiles/olp-en-cefrj/master/cefrj-vocabulary-profile-1.5.csv
curl -fsSL -o dewikt-en.jsonl https://kaikki.org/dewiktionary/Englisch/kaikki.org-dictionary-Englisch.jsonl
curl -fsSL -o de-en.txt.gz https://ftp.tu-chemnitz.de/pub/Local/urz/ding/de-en/de-en.txt.gz && gunzip -f de-en.txt.gz
for f in eng/eng-deu_links.tsv.bz2 eng/eng_sentences.tsv.bz2 deu/deu_sentences.tsv.bz2; do
  curl -fsSL -O "https://downloads.tatoeba.org/exports/per_language/$f"
done
bunzip2 -f eng-deu_links.tsv.bz2 eng_sentences.tsv.bz2 deu_sentences.tsv.bz2
echo "Sources downloaded to $D"
