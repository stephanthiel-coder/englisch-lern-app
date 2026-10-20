#!/usr/bin/env python3
"""
Builds the offline English–German lookup dictionary used to fill in own entries automatically
(type one English or German word → meaning, part of speech and example sentence are suggested).
No AI / API calls – derived deterministically from the same open sources as build_cefr.py.

Selection: every English word or phrase that
  - is a headword in German Wiktionary or the Ding dictionary, and
  - actually occurs in everyday sentences (Tatoeba): words at least MIN_WORD_FREQ times,
    multi-word phrases at least MIN_PHRASE_FREQ times.

Output: public/data/lexicon.json
  { "version": 1, "entries": [[english, pos, german, example, exampleDe, cloze], ...] }
  sorted by frequency (most common first). Empty strings for missing fields.

Usage:
  python3 tools/build_lexicon.py --raw <download dir> [--out public/data/lexicon.json]
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path

# reuse the parsers and ranking from the B1/B2 builder (same directory)
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_cefr as bc  # noqa: E402

VERSION = 1
MIN_WORD_FREQ = 3
MIN_PHRASE_FREQ = 2
MAX_PHRASE_WORDS = 5
POS_ORDER = ["verb", "noun", "adjective", "adverb", "other", "phrase"]
APP_POS = {"verb": "verb", "noun": "noun", "adjective": "adjective", "adverb": "adverb", "other": "other", "phrase": "phrase"}


def phrase_pattern(k: str) -> re.Pattern:
    """'look forward to' also matches 'looking forward to', 'looked forward to' …"""
    first, rest = k.split(" ", 1)
    forms = sorted(bc.inflections(first, "verb", set()) | {first}, key=len, reverse=True)
    return re.compile(r"\b(?:" + "|".join(map(re.escape, forms)) + r") " + re.escape(rest) + r"\b")


def build(raw: Path):
    wikt = bc.load_wiktionary(raw / "dewikt-en.jsonl")
    ding = bc.load_ding(raw / "de-en.txt")
    pairs, by_token, all_by_token = bc.load_tatoeba(raw)
    print(f"wiktionary {len(wikt)}, ding {len(ding)}, tatoeba {len(pairs)}", file=sys.stderr)

    freq = Counter({t: len(s) for t, s in all_by_token.items()})

    # candidate headwords per (key, pos)
    keys: dict[str, set[str]] = {}
    for (k, pos) in list(wikt.keys()) + list(ding.keys()):
        if not re.fullmatch(r"[a-z][a-z' -]*[a-z]", k):
            continue
        keys.setdefault(k, set()).add(pos)

    selected: list[tuple[int, str, set[str]]] = []
    for k, poses in keys.items():
        words = k.split()
        if len(words) == 1:
            f = freq.get(k, 0)
            if f >= MIN_WORD_FREQ:
                selected.append((f, k, poses))
        elif len(words) <= MAX_PHRASE_WORDS:
            rare = min(words, key=lambda w: freq.get(w, 0))
            cands = all_by_token.get(rare, [])
            if len(cands) < MIN_PHRASE_FREQ:
                continue
            pattern = phrase_pattern(k)
            f = sum(1 for s in cands[:3000] if pattern.search(s.lower()))
            if f >= MIN_PHRASE_FREQ:
                selected.append((f, k, poses))
    selected.sort(key=lambda x: (-x[0], x[1]))
    print(f"selected {len(selected)} headwords", file=sys.stderr)

    out = []
    used_examples: set[str] = set()
    stats = Counter()
    for f, k, poses in selected:
        is_phrase = " " in k
        # at most two parts of speech per word, in a useful order; a phrase is one entry
        # main part of speech first: the one with the most head entries in Ding/Wiktionary
        weight = {p: sum(1 for r in ding.get((k, p), []) if r[1] < 50) + 2 * len(wikt.get((k, p), [])) for p in poses}
        ordered = sorted(poses, key=lambda p: (-weight[p], POS_ORDER.index(p) if p in POS_ORDER else 9))[: 1 if is_phrase else 2]
        for pos in ordered:
            look = sorted(poses) if is_phrase else [pos]
            senses = [s for p in look for we in wikt.get((k, p), []) for s in we["senses"]]
            forms = set().union(*(we["forms"] for p in look for we in wikt.get((k, p), [])))
            all_forms = bc.inflections(k, pos, forms)
            ding_rows = sorted(r for p in look for r in ding.get((k, p), []))
            if is_phrase:
                pat = phrase_pattern(k)
                sentences = [x for x in all_by_token.get(min(k.split(), key=lambda w: freq.get(w, 0)), []) if pat.search(x.lower())][:300]
            else:
                sentences = list(dict.fromkeys(x for fm in all_forms for x in all_by_token.get(fm, [])[:300]))[:600]
            german = bc.choose_german(senses, ding_rows, sentences, pairs, "" if is_phrase else pos)
            if not german:
                continue
            example = example_de = cloze = ""
            for sn in senses:
                for text, tr, offsets in sn["examples"]:
                    if len(text) <= 110 and len(text.split()) >= 3:
                        example, example_de = text, tr
                        if offsets:
                            a, b = offsets[0]
                            cloze = text[a:b]
                        break
                if example:
                    break
            if not example:
                stem = bc.german_stem(german.split(", ")[0]) or ""
                picked = bc.pick_tatoeba(k, all_forms, pairs, by_token, used_examples, stem) if not is_phrase else None
                if is_phrase and sentences:
                    best = sorted((x for x in sentences if 4 <= len(x.split()) <= 13 and x not in used_examples), key=lambda x: (0 if stem and stem in pairs[x].lower() else 1, abs(len(x.split()) - 8), x))
                    if best:
                        m = phrase_pattern(k).search(best[0].lower())
                        picked = (best[0], pairs[best[0]], best[0][m.start():m.end()] if m else "")
                if picked:
                    example, example_de, cloze = picked[0], picked[1], picked[2] or ""
                    used_examples.add(example)
            if cloze and cloze not in example:
                cloze = ""
            if example and not cloze:
                cloze = bc.find_form(example, all_forms) or ""
            if is_phrase:
                verbal = "verb" in poses
                english = f"to {k}" if verbal else k
                app_pos = "phrasal_verb" if verbal and len(k.split()) <= 3 else "phrase"
            else:
                english = f"to {k}" if pos == "verb" else k
                app_pos = APP_POS.get(pos, "other")
            out.append([english, app_pos, german, example, example_de, cloze])
            stats["entries"] += 1
            stats["with_example"] += bool(example)
    print(dict(stats), file=sys.stderr)
    return {
        "version": VERSION,
        "sources": [
            "Wiktionary (de.wiktionary.org), CC BY-SA 4.0, via kaikki.org",
            "Ding Wörterbuch Deutsch-Englisch 1.9, TU Chemnitz, GPL v2+",
            "Tatoeba (tatoeba.org), CC BY 2.0 FR",
        ],
        "entries": out,
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--raw", required=True, type=Path)
    here = Path(__file__).resolve().parent.parent
    ap.add_argument("--out", type=Path, default=here / "public" / "data" / "lexicon.json")
    args = ap.parse_args()
    data = build(args.raw)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {args.out} ({args.out.stat().st_size // 1024} KB, {len(data['entries'])} entries)", file=sys.stderr)


if __name__ == "__main__":
    main()
