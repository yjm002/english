# -*- coding: utf-8 -*-
"""Deterministic cloze questions for the unified NCE reader.

Questions are generated at build time from the English passage only. The
runtime keeps its own answers/review state; it never re-generates a question.
"""
import hashlib
import html
import random
import re

QUIZ_VERSION = 2

STOP = set("""
a an the and or but if because so as than that this these those there here
i me my mine you your yours he him his she her hers it its we us our ours
they them their theirs who whom whose which what when where why how
am is are was were be been being do does did done have has had having
will would shall should can could may might must ought to of in on at by for
with without from into onto over under about above below between among through
during before after again further then once all any both each few more most
other some such no nor not only own same too very just also even still yet
yes yeah please thank thanks sorry hello hi oh ah well okay ok right much many little lot
mister missus sir madam mr mrs ms miss dr prof st etc vs eg ie
one two three four five six seven eight nine ten eleven twelve thirteen
fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty
first second third fourth fifth sixth seventh eighth ninth tenth
""".split())

# Closed sets that make a blank ambiguous when several options fit the frame.
BLACKLIST = set("""
german french japanese korean chinese english american italian spanish russian
red blue green black white brown grey gray yellow orange pink purple
monday tuesday wednesday thursday friday saturday sunday
january february march april may june july august september october november december
spring summer autumn winter
mother father mum mom dad son daughter brother sister wife husband uncle aunt
nephew niece cousin grandmother grandfather baby child children boy girl man woman
morning afternoon evening night today tomorrow yesterday
""".split())

ABBR = ("Mr.", "Mrs.", "Ms.", "Dr.", "Prof.", "St.", "No.", "vs.", "etc.", "e.g.", "i.e.")
CONTENT_RE = re.compile(r"[A-Za-z][A-Za-z'-]*")
CJK_RE = re.compile(r"[㐀-鿿]")


def clean(text):
    text = html.unescape(text or "")
    text = text.replace("’", "'").replace("‘", "'")
    text = text.replace("“", '"').replace("”", '"')
    text = text.replace("`", "")
    text = re.sub(r"[  -​]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def strip_tags(text):
    return clean(re.sub(r"<[^>]+>", " ", text or ""))


def strip_speaker(text):
    # B1 dialogue paragraphs look like "MR. BLAKE : Good morning."
    return re.sub(r"^(?:\d(?:st|nd|rd|th)?\s+)?[A-Z][A-Z0-9 .'-]{0,28}\s*:\s*", "", text).strip()


def paragraphs(markup, start, end="</div>"):
    block = re.search(re.escape(start) + r"(.*?)" + re.escape(end), markup or "", re.S)
    if not block:
        return []
    return [strip_speaker(strip_tags(p)) for p in re.findall(r"<p[^>]*>(.*?)</p>", block.group(1), re.S)]


def item_english(book_id, item):
    primary, fallback = [], []
    if book_id == 1:
        primary = paragraphs(item.get("textHtml", ""), '<div class="lt-en">')
        fallback = [strip_speaker(clean(w.get("en", ""))) for w in (item.get("worked") or []) if w.get("en")]
    elif book_id == 2:
        primary = paragraphs(item.get("html", ""), '<div class="passage-en">')
        q = re.search(r'<p class="passage-q">(.*?)</p>', item.get("html", ""), re.S)
        if q:
            fallback.append(strip_tags(q.group(1)))
    elif book_id == 3:
        primary = paragraphs(item.get("html", ""), '<div class="passage">')
    elif book_id == 4:
        primary = [clean(x) for x in (item.get("text", {}).get("passage") or [])]
        q = item.get("text", {}).get("question")
        if q:
            fallback.append(strip_speaker(clean(q)))
        fallback += [clean(w.get("sent", "")) for w in (item.get("sections", {}).get("worked", {}).get("items") or [])]

    def keep(lines):
        merged = []
        for line in lines:
            line = strip_speaker(clean(line))
            if merged and re.search(r"(?:\b[A-Z]\.\s*)+$", merged[-1]):
                merged[-1] += " " + line
            elif line:
                merged.append(line)
        out, seen = [], set()
        for line in merged:
            line = strip_speaker(clean(line))
            line = re.sub(r"(?<=[A-Za-z]):(?=[A-Za-z])", " ", line)
            line = re.sub(r"\s+([,.;:!?])", r"\1", line)
            if not line or CJK_RE.search(line):
                continue
            key = re.sub(r"[^a-z0-9 ]", "", line.lower())
            if key and key not in seen:
                seen.add(key)
                out.append(line)
        return out

    return keep(primary), keep(fallback)


def split_sentences(text):
    text = clean(text)
    for abbr in ABBR:
        text = text.replace(abbr, abbr.replace(".", "<DOT>"))
    text = re.sub(r"(?<![A-Za-z])([A-HJ-Z])\.", r"\1<DOT>", text)
    text = re.sub(r"\s+/\s+", " ", text)
    text = text.replace(" . . . ", " ... ").replace("…", "...")
    parts = re.split(r'(?<=[.!?])["\']?\s+(?=[A-Z"“])', text)
    out = []
    for part in parts:
        part = part.replace("<DOT>", ".").strip()
        part = re.sub(r"\s+", " ", part)
        part = re.sub(r'^(["\']?)([a-z])', lambda m: m.group(1) + m.group(2).upper(), part)
        if not part or CJK_RE.search(part):
            continue
        words = CONTENT_RE.findall(part)
        if not (1 <= len(words) <= 34):
            continue
        out.append(part)
    return out


def base_forms(word):
    w = word.lower()
    forms = {w}
    for suffix in ("ing", "ed", "es", "s"):
        if w.endswith(suffix) and len(w) - len(suffix) >= 3:
            forms.add(w[: -len(suffix)])
    if w.endswith("ied") and len(w) > 4:
        forms.add(w[:-3] + "y")
    if w.endswith("ed") and len(w) > 4:
        forms.add(w[:-1])
    if w.endswith("ing") and len(w) > 5:
        forms.add(w[:-3] + "e")
    if w.endswith("ing") and len(w) > 5 and w[-4] == w[-5]:
        forms.add(w[:-4])
    if w.endswith("ed") and len(w) > 4 and w[-3] == w[-4]:
        forms.add(w[:-3])
    return forms


def pos_of(gloss):
    match = re.match(r"\s*(?:\[[^\]]*\]\s*)?([a-z]{1,3})\.", gloss or "")
    return match.group(1) if match else ""


def word_count(sentence, word):
    return len(re.findall(r"\b" + re.escape(word) + r"\b", sentence, re.I))


def has_inflected_twin(sentence, word):
    mine = base_forms(word)
    for token in CONTENT_RE.findall(sentence):
        if token.lower() == word.lower():
            continue
        if base_forms(token) & mine:
            return True
    return False


def gloss_from_plain(plain):
    plain = strip_tags(plain)
    match = re.match(r"^([A-Za-z][A-Za-z'-]*)\s*/[^/]+/\s*(.+)$", plain)
    if match:
        return match.group(1), match.group(2).strip()
    match = re.match(r"^([A-Za-z][A-Za-z'-]*)\s+(.+)$", plain)
    if match:
        return match.group(1), match.group(2).strip()
    match = re.match(r"^([A-Za-z][A-Za-z'-]*)$", plain)
    if match:
        return match.group(1), ""
    return None, ""


def item_glosses(book_id, item):
    out = {}
    if book_id == 1:
        for concept in item.get("concepts") or []:
            word = None
            m = re.search(r'data-say="([^"]+)"', concept.get("html", ""))
            if m:
                word = clean(m.group(1)).lower()
            if not word:
                word, _ = gloss_from_plain(concept.get("plain", ""))
            if word:
                _, gloss = gloss_from_plain(concept.get("plain", ""))
                out[word.lower()] = gloss or strip_tags(concept.get("plain", ""))
    elif book_id == 2:
        block = re.search(r'<section class="sec sec-vocab">(.*?)</section>', item.get("html", ""), re.S)
        if block:
            for strong, rest in re.findall(r"<li><strong>(.*?)</strong>(.*?)</li>", block.group(1), re.S):
                word = strip_tags(strong).lower()
                gloss = strip_tags(rest)
                if word:
                    out[word] = gloss
    elif book_id == 3:
        for entry in item.get("vocab") or []:
            word = clean(entry.get("t", "")).lower()
            gloss = strip_tags(entry.get("g", ""))
            if word:
                out[word] = gloss
    elif book_id == 4:
        for entry in ((item.get("sections") or {}).get("concepts") or {}).get("items") or []:
            word = clean(entry.get("word", "")).lower()
            gloss = strip_tags(entry.get("def", "") or entry.get("note", ""))
            if word:
                out[word] = gloss
    return out


def match_gloss(word, glosses):
    low = word.lower()
    if low in glosses:
        return glosses[low]
    for form in sorted(base_forms(low), key=len, reverse=True):
        if form in glosses:
            return glosses[form]
    # No prefix fallback: "fire" must not inherit the gloss of "fireman".
    return ""


def candidate_words(sentence, glosses, allow_initial=False, allow_blacklist=False, min_len=4):
    tokens = list(CONTENT_RE.finditer(sentence))
    found = []
    for index, match in enumerate(tokens):
        raw = match.group(0)
        low = raw.lower()
        if len(raw) < min_len or "'" in raw or "-" in raw:
            continue
        if low in STOP:
            continue
        if not allow_blacklist and low in BLACKLIST:
            continue
        if raw[0].isupper() and not (allow_initial and index == 0 and match_gloss(raw, glosses)):
            continue
        if word_count(sentence, raw) != 1:
            continue
        if has_inflected_twin(sentence, raw):
            continue
        gloss = match_gloss(raw, glosses)
        found.append({
            "word": raw,
            "gloss": gloss,
            "score": (0 if gloss else 1, 1 if index == 0 else 0, abs(len(raw) - 7), index),
        })
    found.sort(key=lambda x: x["score"])
    return found


def make_question(book_id, n, index, sentence, word, glosses, local_pool, pool, seed, blocked=()):
    answer = word["word"]
    pattern = re.compile(r"\b" + re.escape(answer) + r"\b", re.I)
    prompt = pattern.sub("{{blank}}", sentence, count=1)
    if "{{blank}}" not in prompt:
        return None

    rng = random.Random(seed)
    answer_forms = base_forms(answer)
    used = {t.lower() for t in CONTENT_RE.findall(sentence)}
    picked = []
    for source in (local_pool, pool):
        for strict in (True, False):
            choices = []
            for candidate in source:
                low = candidate.lower()
                if len(candidate) < 4 or len(candidate) > 13 or not candidate.isalpha() or "'" in candidate or "-" in candidate:
                    continue
                if low in STOP or low in BLACKLIST or low in used or low in blocked:
                    continue
                if candidate[0].isupper() and not answer[0].isupper():
                    continue
                if base_forms(candidate) & answer_forms:
                    continue
                if strict and candidate[0].lower() == answer[0].lower() and len(candidate) == len(answer):
                    continue
                if strict and abs(len(candidate) - len(answer)) > 4:
                    continue
                choices.append(candidate)
            choices = sorted(set(choices), key=lambda x: (abs(len(x) - len(answer)), x.lower()))
            answer_pos = pos_of(word.get("gloss", ""))
            if answer_pos:
                same = [c for c in choices if pos_of(glosses.get(c.lower(), "")) == answer_pos]
                if len(same) >= 3:
                    choices = same
            if len(choices) >= 3:
                picked = rng.sample(choices, 3)
                break
        if len(picked) >= 3:
            break
    if len(picked) < 3:
        return None

    if answer[0].isupper():
        picked = [x[0].upper() + x[1:] for x in picked]
    options = [answer] + picked
    rng.shuffle(options)
    digest = hashlib.sha1((str(book_id) + "|" + str(n) + "|" + prompt + "|" + answer + "|"
                           + "|".join(sorted(options))).encode("utf-8")).hexdigest()[:10]
    return {
        "qid": "v" + str(QUIZ_VERSION) + "-" + str(book_id) + "-" + str(n) + "-" + digest,
        "prompt": prompt,
        "answer": answer,
        "options": options,
        "mask": answer[0] + "_" * (len(answer) - 1),
        "length": len(answer),
        "gloss": word.get("gloss", ""),
    }


def choose(questions, strict=True, avoid=()):
    def template(sentence, word):
        return re.sub(r"\b" + re.escape(word) + r"\b", "", sentence, count=1, flags=re.I).lower().strip()

    def search(start, chosen, used, templates):
        if len(chosen) == 3:
            return chosen
        for i in range(start, len(questions)):
            sentence, candidates = questions[i]
            for cand in candidates[:6]:
                key = cand["word"].lower()
                if key in used:
                    continue
                shape = template(sentence, cand["word"])
                if strict and shape in templates:
                    continue
                prompt = re.sub(r"\b" + re.escape(cand["word"]) + r"\b", "{{blank}}", sentence, count=1, flags=re.I)
                if prompt in avoid:
                    continue
                result = search(i + 1, chosen + [(sentence, cand)],
                                used | {key}, templates | {shape})
                if result:
                    return result
        return None

    return search(0, [], set(), set())


def build_for_item(book_id, item, pool, glossary, avoid_prompts=()):
    primary, fallback = item_english(book_id, item)
    glosses = dict(glossary or {})
    glosses.update(item_glosses(book_id, item))
    sentences = []
    for line in primary + fallback:
        for sentence in split_sentences(line):
            if sentence not in sentences:
                sentences.append(sentence)

    primary_set = set()
    for line in primary:
        primary_set.update(split_sentences(line))

    tiers = [
        (primary_set, 8, 30, False, False),
        (primary_set, 4 if book_id == 1 else 5, 30, False, False),
        (set(sentences), 4 if book_id == 1 else 5, 30, False, False),
        (set(sentences), 1 if book_id == 1 else 2, 30, True, False),
        (set(sentences), 1 if book_id == 1 else 2, 30, True, True),
    ]
    chosen = None
    relaxed = None
    last_strict = None
    for tier_index, (allowed, low, high, initial, blacklist) in enumerate(tiers):
        options = []
        for sentence in sentences:
            if sentence not in allowed:
                continue
            count = len(CONTENT_RE.findall(sentence))
            if not (low <= count <= high):
                continue
            cands = candidate_words(sentence, glosses, allow_initial=initial, allow_blacklist=blacklist)
            if cands:
                context = sentence
                index = sentences.index(sentence)
                if index and len(CONTENT_RE.findall(sentence)) == 1:
                    previous = sentences[index - 1]
                    if (previous.endswith("?") and len(CONTENT_RE.findall(previous)) >= 2
                            and all(word_count(previous, c["word"]) == 0 for c in cands)):
                        context = previous + " — " + sentence
                options.append((context, cands))
        # Prefer real sentences over one-word exclamations, without reordering
        # the rest of the passage.
        options.sort(key=lambda pair: len(CONTENT_RE.findall(pair[0])) <= 1)
        if not options:
            continue
        picked = choose(options, strict=True, avoid=avoid_prompts)
        if picked:
            if tier_index < 4:
                chosen = picked
                break
            last_strict = last_strict or picked
        if not relaxed:
            relaxed = choose(options, strict=False, avoid=avoid_prompts)
    chosen = chosen or relaxed or last_strict
    if not chosen:
        return []

    item_words = set(item_glosses(book_id, item))
    out = []
    for index, (sentence, cand) in enumerate(chosen):
        question = make_question(book_id, item["n"], index, sentence, cand, glosses,
                                 [], pool,
                                 seed=book_id * 100000 + item["n"] * 100 + index, blocked=item_words)
        if question:
            out.append(question)
    return out


def add_quizzes(book):
    book_id = book["id"]
    glossary = {}
    if book_id == 1:
        for entry in book.get("glossary") or []:
            term = clean(entry.get("term", "")).lower()
            if term:
                glossary[term] = strip_tags(entry.get("def", ""))
    local = {}
    for item in book["items"]:
        local.update(item_glosses(book_id, item))
    extra = set()
    for item in book["items"]:
        primary, fallback = item_english(book_id, item)
        for line in primary + fallback:
            for token in CONTENT_RE.findall(line):
                low = token.lower()
                if 4 <= len(token) <= 13 and "'" not in token and "-" not in token and low not in STOP:
                    extra.add(token)
    pool = sorted(set(local) | set(glossary) | extra)
    gloss_all = dict(glossary)
    gloss_all.update(local)

    seen_prompts = set()
    for item in book["items"]:
        item["quiz"] = build_for_item(book_id, item, pool, gloss_all, seen_prompts)
        seen_prompts.update(q["prompt"] for q in item["quiz"])
        item["quizVersion"] = QUIZ_VERSION
    return book


if __name__ == "__main__":
    import json
    import sys
    from pathlib import Path

    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except AttributeError:
        pass

    root = Path(__file__).resolve().parent
    data = {}
    for name in ("b1", "b2", "b3", "b4"):
        data[name] = json.loads((root / "data" / (name + ".json")).read_text(encoding="utf-8"))
    books = [
        {"id": 1, "items": data["b1"]["chapters"], "glossary": data["b1"]["glossary"]},
        {"id": 2, "items": data["b2"]["lessons"]},
        {"id": 3, "items": data["b3"]["lessons"]},
        {"id": 4, "items": data["b4"]["lessons"]},
    ]
    for book in books:
        add_quizzes(book)
        counts = [len(x.get("quiz") or []) for x in book["items"]]
        bad = [x["n"] for x, c in zip(book["items"], counts) if c < 3]
        print("book", book["id"], "items", len(counts), "min", min(counts),
              "with3", sum(c >= 3 for c in counts), "bad", bad[:20])
    for book in books:
        for item in book["items"][:2]:
            print("\nB%d n%d %s" % (book["id"], item["n"], item.get("en") or item.get("title")))
            for q in item.get("quiz") or []:
                print(" ", q["prompt"])
                print("   ->", q["answer"], q["mask"], "|", q["gloss"], "|", q["options"])
