#!/usr/bin/env python3
"""
Builds the offline B1/B2 dictionary for the app from free, open data sources.
No AI / API calls – everything is derived deterministically from the downloaded files.

Sources (download with tools/download_sources.sh):
  - CEFR-J Wordlist 1.5 (Tono Laboratory, TUFS) – word list with CEFR levels
    https://github.com/openlanguageprofiles/olp-en-cefrj  (free use with citation)
  - German Wiktionary, English entries, extracted by kaikki.org (wiktextract)
    https://kaikki.org/dewiktionary/Englisch/  (CC BY-SA 4.0) – German meanings + example sentences
  - Ding dictionary de-en 1.9 (TU Chemnitz)  https://dict.tu-chemnitz.de/  (GPL v2+) – fallback meanings
  - Tatoeba sentence pairs eng–deu  https://tatoeba.org  (CC BY 2.0 FR) – fallback example sentences

Output: public/data/cefr.json
  {
    "version": ..., "sources": [...],
    "levels":  { "<curated seed id>": "B1", ... },   # CEFR level for already curated app entries
    "entries": [ { id, english, german, pos, level, example?, exampleDe?, cloze?, usage? } ]
  }

Usage:
  python3 tools/build_cefr.py --raw <download dir> [--out public/data/cefr.json]
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

LEVELS = ("A1", "A2", "B1", "B2")
VERSION = 3

POS_MAP = {
    "noun": "noun",
    "verb": "verb",
    "be-verb": "verb",
    "do-verb": "verb",
    "have-verb": "verb",
    "modal auxiliary": "verb",
    "adjective": "adjective",
    "adverb": "adverb",
}
WIKT_POS = {"noun": "noun", "verb": "verb", "adj": "adjective", "adv": "adverb", "phrase": "phrase"}
DING_TAG = {
    "noun": ("{n}", "{m}", "{f}", "{pl}"),
    "verb": ("{v}", "{vt}", "{vi}", "{vr}"),
    "adjective": ("{adj}",),
    "adverb": ("{adv}",),
    "other": ("{prp}", "{conj}", "{pron}", "{interj}", "{num}", "{art}"),
}
# placeholders in Ding's English column ("to abolish sth.", "to convince sb. of sth.")
DING_PLACEHOLDER = re.compile(r"\b(sth\.|sb\.'s|sb\.|sth|sb|so\.|oneself|yourself|one's|somebody|something|someone)(?=\s|$)")

# Wiktionary glosses sometimes carry editorial remarks – strip them
GLOSS_NOISE = re.compile(r"\s*\[[^\]]*\]|\s*\{[^}]*\}|Wiktionary:.*", re.I)


# ---------------------------------------------------------------- helpers

def norm(s: str) -> str:
    s = unicodedata.normalize("NFKC", s).replace("’", "'").strip().lower()
    return re.sub(r"\s+", " ", s)


def slug(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-") or "x"


def tokenize(sentence: str) -> list[str]:
    return re.findall(r"[a-z]+(?:'[a-z]+)?", sentence.lower())


def inflections(word: str, pos: str, extra: set[str]) -> set[str]:
    """Simple English inflection rules plus forms listed in Wiktionary."""
    w = word.lower()
    forms = {w} | {f.lower() for f in extra}
    if " " in w:
        return forms
    if pos in ("noun", "verb"):
        if re.search(r"(s|x|z|ch|sh)$", w):
            forms.add(w + "es")
        elif re.search(r"[^aeiou]y$", w):
            forms.add(w[:-1] + "ies")
        else:
            forms.add(w + "s")
    if pos == "verb":
        if w.endswith("e"):
            forms |= {w + "d", w[:-1] + "ing"}
        elif re.search(r"[^aeiou]y$", w):
            forms |= {w[:-1] + "ied", w + "ing"}
        else:
            forms |= {w + "ed", w + "ing"}
            if re.search(r"[^aeiou][aeiou][bdgklmnprt]$", w) and len(w) <= 6:
                forms |= {w + w[-1] + "ed", w + w[-1] + "ing"}
    if pos == "adjective" and len(w) <= 6:
        base = w[:-1] if w.endswith("e") else w[:-1] + "i" if re.search(r"[^aeiou]y$", w) else w
        forms |= {base + "er", base + "est"}
    return forms


def clean_gloss(g: str) -> str:
    g = GLOSS_NOISE.sub("", g).strip(" ;,.:")
    g = re.sub(r"\s+", " ", g)
    return g


def shorten_german(parts: list[str], limit: int = 70) -> str:
    out: list[str] = []
    seen = set()
    for p in parts:
        for piece in re.split(r";\s*", p):
            piece = piece.strip(" ,")
            key = piece.lower()
            if not piece or key in seen:
                continue
            candidate = "; ".join(out + [piece])
            if out and len(candidate) > limit:
                return "; ".join(out)
            seen.add(key)
            out.append(piece)
    return "; ".join(out)


# ---------------------------------------------------------------- sources

def load_cefrj(path: Path):
    rows = []
    with path.open(encoding="utf-8") as f:
        for r in csv.DictReader(f):
            heads = [h.strip() for h in r["headword"].split("/") if h.strip()]
            if not heads:
                continue
            rows.append({"heads": heads, "pos_raw": r["pos"].strip(), "level": r["CEFR"].strip()})
    return rows


def load_wiktionary(path: Path):
    """(word, pos) -> list of entries with senses (German glosses) and examples."""
    index: dict[tuple[str, str], list[dict]] = defaultdict(list)
    with path.open(encoding="utf-8") as f:
        for line in f:
            e = json.loads(line)
            title = e.get("pos_title", "")
            if "Form" in title or "form" in title:  # conjugated/declined forms, not lemmas
                continue
            pos = WIKT_POS.get(e.get("pos", ""))
            if not pos:
                continue
            senses = []
            for s in e.get("senses", []):
                glosses = [clean_gloss(g) for g in s.get("glosses", []) if g]
                glosses = [g for g in glosses if g and len(g) < 90]
                examples = [
                    (x["text"].strip(), x.get("translation", "").strip(), x.get("bold_text_offsets"))
                    for x in s.get("examples", [])
                    if x.get("text") and x.get("translation")
                ]
                if glosses:
                    senses.append({"glosses": glosses, "examples": examples})
            if not senses:
                continue
            forms = {f["form"] for f in e.get("forms", []) if f.get("form") and re.fullmatch(r"[A-Za-z' -]+", f["form"]) and f["form"] not in ("I", "you", "we", "they", "he", "she", "it")}
            index[(norm(e["word"]), pos)].append({"senses": senses, "forms": forms})
    return index


def load_ding(path: Path):
    """english headword (lower, without 'to ') + pos -> German translations, in dictionary order."""
    index: dict[tuple[str, str], list[str]] = defaultdict(list)
    with path.open(encoding="utf-8") as f:
        for line in f:
            if line.startswith("#") or "::" not in line:
                continue
            de, en = line.rstrip("\n").split("::", 1)
            # grammar tags may contain ";" ("{prp; +Gen.}") – protect them before splitting alternatives
            de = re.sub(r"\{[^}]*\}", lambda m: m.group(0).replace(";", ","), de)
            de_segs, en_segs = de.split("|"), en.split("|")
            # segment 0 is the head entry; later segments are inflections/examples (aligned by position)
            for seg_no, (de_seg, en_seg) in enumerate(zip(de_segs, en_segs)):
                if seg_no > 3:
                    break
                de_alts = [a.strip() for a in de_seg.split(";") if a.strip()]
                en_alts = [a.strip() for a in en_seg.split(";") if a.strip()]
                if not de_alts:
                    continue
                tags = ["{" + t + "}" for t in re.findall(r"\{([a-z]+)", de_seg)]
                pos = next((p for p, t in DING_TAG.items() if any(x in tags for x in t)), None)
                inflection_seg = seg_no > 0 and not pos  # untagged later segment: inflections or sub-phrases
                if not pos:
                    pos = "other"  # untagged head entries, e.g. "übrigens :: by the way"
                # subject-area tags like [techn.] [med.] mark specialist meanings; colloquial/regional ones are fine
                domain = any(t not in ("[ugs.]", "[Br.]", "[Am.]", "[übtr.]") for t in re.findall(r"\[[^\]]*\]", de_seg + en_seg))
                # keep jdn./etw. placeholders: "aus jdm./etw. schlau werden" reads wrong without them
                german = re.sub(r"\{[^}]*\}|\[[^\]]*\]|\([^)]*\)", "", de_alts[0]).strip()
                german = re.sub(r"\s+", " ", german).strip(" ,")
                if not german or len(german) > 60:
                    continue
                for rank, alt in enumerate(en_alts):
                    raw_key = norm(re.sub(r"\[[^\]]*\]|\([^)]*\)", "", alt))
                    key = re.sub(r"\s+", " ", DING_PLACEHOLDER.sub("", raw_key.removeprefix("to "))).strip(" .,")
                    if not key:
                        continue
                    p = pos
                    if inflection_seg:
                        if raw_key.startswith("to ") and " " in key:
                            p = "verb"  # sub-phrase like "to keep in touch"
                        elif " " in key and not re.search(r"[.?!]$", alt.strip()):
                            p = "other"  # fixed expression like "in touch"
                        elif " " not in key and re.search(r"(ed|ing|en)$", key):
                            p = "adjective"  # participle like "frustrated"
                        else:
                            continue  # "he shields", example sentences …
                    index[(key, p)].append((domain, rank + seg_no * 50, len(de_alts), german))
    return {k: sorted(v) for k, v in index.items()}


def load_tatoeba(raw: Path):
    """english sentence -> shortest German translation; plus token index."""
    eng = {}
    with (raw / "eng_sentences.tsv").open(encoding="utf-8") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) == 3:
                eng[parts[0]] = parts[2]
    deu = {}
    with (raw / "deu_sentences.tsv").open(encoding="utf-8") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) == 3:
                deu[parts[0]] = parts[2]
    pairs: dict[str, str] = {}
    with (raw / "eng-deu_links.tsv").open(encoding="utf-8") as f:
        for line in f:
            a, b = line.split()
            if a in eng and b in deu:
                e, d = eng[a], deu[b]
                if e not in pairs or len(d) < len(pairs[e]):
                    pairs[e] = d
    by_token: dict[str, list[str]] = defaultdict(list)
    all_by_token: dict[str, list[str]] = defaultdict(list)
    for sentence in pairs:
        toks = set(tokenize(sentence))
        for t in toks:
            all_by_token[t].append(sentence)
        n = len(sentence.split())
        if 4 <= n <= 13 and not re.search(r"\b(Tom|Mary|John)\b", sentence):
            for t in toks:
                by_token[t].append(sentence)
    return pairs, by_token, all_by_token


# ---------------------------------------------------------------- choosing the German meaning

FILLER = {"sich", "etw.", "etw", "jdn.", "jdm.", "jds.", "jdn", "jdm", "jemanden", "jemandem", "etwas", "der", "die", "das", "ein", "eine", "einen", "zu", "von", "mit", "an", "auf", "in"}
DEFINITION = re.compile(r"\b(einer|eines|jemand,|Person, die|etwas, das|Plural|Singular|auch|veraltet|Wiktionary)\b")


def german_stem(candidate: str) -> str | None:
    words = [w for w in re.findall(r"[A-Za-zÄÖÜäöüß-]+", candidate) if w.lower() not in FILLER]
    if not words:
        return None
    w = max(words, key=len).lower()
    return w[: max(4, len(w) - 2)] if len(w) > 4 else w


def strip_article(p: str) -> str:
    return re.sub(r"^(der|die|das|ein|eine)\s+", "", p.strip())


def cooccurrence(stem: str, sentences: list[str], pairs) -> int:
    return sum(1 for s in sentences if stem in pairs[s].lower())


def simplify_verb(german: str) -> str:
    """'von einer Sachlage/Notwendigkeit überzeugen' -> 'überzeugen' (keeps a reflexive 'sich').
    Only for single-word English verbs – idioms keep their full German wording."""
    words = german.split()
    if len(words) <= 3:
        return german
    return ("sich " if "sich" in words else "") + words[-1]


def choose_german(wiki_senses, ding_rows, sentences, pairs, pos: str = "") -> str:
    """Rank candidate meanings: how often they appear in German translations of real sentences
    containing the English word (Tatoeba), then dictionary order; specialist/definition-like ones last."""
    cands: dict[str, tuple] = {}
    for i, sense in enumerate(wiki_senses[:6]):
        for g in sense["glosses"][:1]:
            for j, piece in enumerate(re.split(r"[;,]\s*", g)):
                piece = strip_article(piece).strip(" .")
                if not piece or len(piece) > 40 or ":" in piece:
                    continue
                penalty = 1 if DEFINITION.search(piece) or len(piece.split()) > 4 else 0
                cands.setdefault(piece, (penalty, i * 10 + j))
    for k, (domain, rank, nalts, german) in enumerate(ding_rows[:40]):
        german = strip_article(german)
        if pos == "verb":
            german = simplify_verb(german)
        cands.setdefault(german, (2 if domain else 1 if len(german) > 30 else 0, 100 + rank * 20 + k))
    if not cands:
        return ""
    scored = []
    for text, (penalty, order) in cands.items():
        stem = german_stem(text)
        co = cooccurrence(stem, sentences, pairs) if stem else 0
        scored.append((text, co, penalty, order))
    best_co = max(c for _, c, _, _ in scored)
    if best_co >= 2:
        scored.sort(key=lambda x: (-x[1], x[2], x[3]))
        picked = [t for t, c, p, _ in scored if c >= max(2, best_co * 0.15) and p < 2][:3] or [scored[0][0]]
    else:
        scored.sort(key=lambda x: (x[2], x[3]))
        picked = [t for t, _, p, _ in scored if p == scored[0][2]][:3]
    out: list[str] = []
    bare = lambda x: re.sub(r"\b(jdn|jdm|jds|etw|sich)\.?\s*", "", x).strip().lower()
    for t in picked:
        if all(bare(t) != bare(o) for o in out) and len(", ".join(out + [t])) <= 60:
            out.append(t)
    return ", ".join(out)


# ---------------------------------------------------------------- build

def find_form(sentence: str, forms: set[str]) -> str | None:
    for m in re.finditer(r"[A-Za-z]+(?:'[a-z]+)?", sentence):
        if m.group(0).lower() in forms:
            return m.group(0)
    return None


def pick_tatoeba(word: str, forms: set[str], pairs, by_token, used: set[str], stem: str = ""):
    if " " in word:
        first = word.split()[0].lower()
        candidates = [s for s in by_token.get(first, []) if word.lower() in s.lower()]
    else:
        candidates = []
        for f in forms:
            candidates.extend(by_token.get(f, []))
    candidates = [s for s in dict.fromkeys(candidates) if s not in used]
    if not candidates:
        return None
    # prefer sentences whose translation uses the chosen meaning, then 6–10 words, then shorter German
    candidates.sort(key=lambda s: (0 if stem and stem in pairs[s].lower() else 1, abs(len(s.split()) - 8), len(pairs[s]), s))
    s = candidates[0]
    cloze = word if " " in word and word in s else find_form(s, forms)
    return s, pairs[s], cloze


def build(raw: Path, seed_dir: Path):
    cefr = load_cefrj(raw / "cefrj.csv")
    print(f"CEFR-J: {len(cefr)} rows", file=sys.stderr)
    wikt = load_wiktionary(raw / "dewikt-en.jsonl")
    print(f"Wiktionary lemmas: {len(wikt)}", file=sys.stderr)
    ding = load_ding(raw / "de-en.txt")
    print(f"Ding headwords: {len(ding)}", file=sys.stderr)
    pairs, by_token, all_by_token = load_tatoeba(raw)
    print(f"Tatoeba pairs: {len(pairs)}", file=sys.stderr)

    # curated app entries: tag them with their level instead of duplicating them
    curated: dict[tuple[str, str], str] = {}
    curated_keys: dict[str, str] = {}
    for f in sorted(seed_dir.glob("*.json")):
        for e in json.loads(f.read_text(encoding="utf-8")):
            k = norm(e["english"]).removeprefix("to ")
            pos = "verb" if e["pos"] == "phrasal_verb" else e["pos"]
            curated.setdefault((k, pos), e["id"])
            curated_keys.setdefault(k, e["id"])

    order = {"A1": 0, "A2": 1, "B1": 2, "B2": 3}
    # lowest level at which a word appears with ANY part of speech: "want" (verb, A1) makes
    # the B2 entry "want" (noun) a further meaning of a known word, not a brand-new word
    first_level: dict[str, int] = {}
    for row in cefr:
        k = norm(row["heads"][0])
        first_level[k] = min(first_level.get(k, 9), order.get(row["level"], 9))

    levels: dict[str, str] = {}
    entries = []
    used_examples: set[str] = set()
    stats = defaultdict(int)
    seen = set()

    for row in cefr:
        level, pos = row["level"], POS_MAP.get(row["pos_raw"], "other")
        word = row["heads"][0]
        key = norm(word)
        # tag curated entries (all levels), keep the lowest level if listed twice
        cid = curated.get((key, pos)) or (curated_keys.get(key) if pos == "other" else None)
        if cid:
            if cid not in levels or order.get(level, 9) < order.get(levels[cid], 9):
                levels[cid] = level
            if level in LEVELS:
                stats["curated"] += 1
            continue
        if level not in LEVELS or (key, pos) in seen:
            continue
        seen.add((key, pos))
        stats["total"] += 1

        example = example_de = cloze = None
        forms: set[str] = set()

        wentries = wikt.get((key, pos)) or ([] if pos != "other" else next((v for (k, _), v in wikt.items() if k == key), []))
        senses = [sn for we in wentries for sn in we["senses"]]
        if wentries:
            forms = set().union(*(we["forms"] for we in wentries))
        ding_rows = ding.get((key, pos)) or (next((ding[(key, p)] for p in DING_TAG if (key, p) in ding), None) if pos == "other" else None)
        all_forms = inflections(word, pos, forms)
        if " " in word:
            sentences = [x for x in all_by_token.get(word.split()[0].lower(), []) if word.lower() in x.lower()][:400]
        else:
            sentences = list(dict.fromkeys(x for f in all_forms for x in all_by_token.get(f, [])[:400]))[:800]
        german = choose_german(senses, ding_rows or [], sentences, pairs, pos)
        if not german:
            stats["no_german"] += 1
            continue
        stats["german_wikt" if senses else "german_ding"] += 1

        main_stem = german_stem(german.split(", ")[0]) or ""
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

        if cloze and cloze not in (example or ""):
            cloze = None
        if example and not cloze:
            cloze = find_form(example, all_forms)
        if not example:
            picked = pick_tatoeba(word, all_forms, pairs, by_token, used_examples, main_stem)
            if picked:
                example, example_de, cloze = picked
                used_examples.add(example)
                stats["example_tatoeba"] += 1
        else:
            stats["example_wikt"] += 1
        if not example:
            stats["no_example"] += 1

        english = f"to {word}" if pos == "verb" and " " not in word and row["pos_raw"] == "verb" else word
        entry = {
            "id": f"cefr-{level.lower()}-{slug(word)}-{pos}",
            "english": english,
            "german": german,
            "pos": pos,
            "level": level,
        }
        if example:
            entry["example"] = example
            entry["exampleDe"] = example_de
            if cloze and cloze in example:
                entry["cloze"] = cloze
        secondary = first_level.get(key, 9) < order[level]
        pos_label = {"noun": "Substantiv", "verb": "Verb", "adjective": "Adjektiv", "adverb": "Adverb"}.get(pos, row["pos_raw"])
        if secondary:
            entry["usage"] = f"Weitere Bedeutung eines bekannten Wortes (hier als {pos_label})"
        elif row["pos_raw"] not in POS_MAP:
            entry["usage"] = row["pos_raw"]
        entry["_secondary"] = secondary
        entry["_freq"] = sum(len(all_by_token.get(f, [])) for f in all_forms) if " " not in word else len(sentences)
        entries.append(entry)

    # learning order inside each level: most frequent words first (Tatoeba frequency), ties alphabetical
    # further meanings of already known words come after the genuinely new words of a level
    entries.sort(key=lambda x: (x["level"], x["_secondary"], -x["_freq"], x["english"]))
    for x in entries:
        del x["_freq"], x["_secondary"]
    for k in ("total", "curated", "german_wikt", "german_ding", "no_german", "example_wikt", "example_tatoeba", "no_example"):
        print(f"{k:16} {stats[k]}", file=sys.stderr)
    return {
        "version": VERSION,
        "sources": [
            "CEFR-J Wordlist Version 1.5, compiled by Yukio Tono, Tokyo University of Foreign Studies (http://www.cefr-j.org)",
            "Wiktionary (de.wiktionary.org), CC BY-SA 4.0, extracted by kaikki.org / wiktextract",
            "Ding Wörterbuch Deutsch-Englisch 1.9, Frank Richter, TU Chemnitz, GPL v2+",
            "Tatoeba (tatoeba.org), CC BY 2.0 FR",
        ],
        "levels": levels,
        "entries": entries,
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--raw", required=True, type=Path, help="directory with the downloaded source files")
    here = Path(__file__).resolve().parent.parent
    ap.add_argument("--out", type=Path, default=here / "public" / "data" / "cefr.json")
    ap.add_argument("--seed", type=Path, default=here / "src" / "data" / "seed")
    args = ap.parse_args()
    data = build(args.raw, args.seed)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {args.out} ({args.out.stat().st_size // 1024} KB, {len(data['entries'])} entries, {len(data['levels'])} curated tagged)", file=sys.stderr)


if __name__ == "__main__":
    main()
