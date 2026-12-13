# -*- coding: utf-8 -*-
"""Bundle the four NCE study sites into one reading desk."""
import html
import json
import re
import sys
from pathlib import Path

from quizgen import add_quizzes

ROOT = Path(__file__).resolve().parent.parent
SITE = Path(__file__).resolve().parent
DATA_DIR = SITE / "data"
OUT = ROOT / "新概念英语-四卷.html"

META = {
    1: {"en": "First Things First", "zh": "英语初阶", "color": "#2f6f62",
        "count": "144 课，72 章精读", "note": "从一声 Excuse me 开始：指认、称呼、存在、进行，直到从句与被动。"},
    2: {"en": "Practice and Progress", "zh": "实践与进步", "color": "#2c5f9e",
        "count": "96 课，4 个单元", "note": "把语法放进故事：叙事时态、从句、条件句与被动语态。"},
    3: {"en": "Developing Skills", "zh": "培养技能", "color": "#8a6a2f",
        "count": "60 课，3 个单元", "note": "从读懂到写对：长句、论证、倒装与书面语衔接。"},
    4: {"en": "Fluency in English", "zh": "流利英语", "color": "#7a3e52",
        "count": "48 课，6 个单元", "note": "拆长句，读思想：原文、注释、译文与难句结构。"},
}


def strip_tags(text):
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def extract_const(path, marker="const DATA = "):
    source = path.read_text(encoding="utf-8")
    start = source.index(marker) + len(marker)
    data, _ = json.JSONDecoder().raw_decode(source[start:])
    return data


def extract_book1():
    source = (ROOT / "新概念英语第一册-学习站.html").read_text(encoding="utf-8")
    match = re.search(r'<script type="application/json" id="nce-data">(.*?)</script>', source, re.S)
    return json.loads(match.group(1))


def rewrite_links(value, book_id):
    if isinstance(value, str):
        return value.replace("#/lesson/", f"#/book/{book_id}/lesson/")
    if isinstance(value, list):
        return [rewrite_links(item, book_id) for item in value]
    if isinstance(value, dict):
        return {key: rewrite_links(item, book_id) for key, item in value.items()}
    return value


STOP = re.compile(
    r"^(New words|Written exercise|Notes on the text|Comprehension|Summary writing|"
    r"Structure|Vocabulary|Letter writing|Key structures|Exercises|Special difficulties|"
    r"Multiple choice|Unit \d+ Lesson)",
    re.I,
)


def esc_text(text):
    return html.escape(html.unescape(text), quote=False)


def plain_lines(raw):
    lines = []
    for line in re.sub(r"<[^>]+>", "", raw).splitlines():
        line = re.sub(r"^#{1,6}\s*", "", line.strip()).strip()
        if line:
            lines.append(line)
    return lines


def split_sentences(lines):
    out, buf = [], ""
    for line in lines:
        buf = (buf + " " + line).strip() if buf else line
        if re.search(r'[.!?。！？]["\'”’)]?$', buf):
            out.append(buf)
            buf = ""
    if buf:
        out.append(buf)
    return out


def lesson_blocks(md_text):
    marks = list(re.finditer(r"(?m)^#{1,6}\s*Lesson\s+(\d+)(?=\s|$)([^\n]*)$", md_text))
    blocks = {}
    for i, mark in enumerate(marks):
        n = int(mark.group(1))
        end = marks[i + 1].start() if i + 1 < len(marks) else len(md_text)
        body = md_text[mark.end():end]
        if len(body) > len(blocks.get(n, "")):
            blocks[n] = body
    return blocks


def parse_b1_lesson(body):
    lines = plain_lines(body)
    instr = next((i for i, line in enumerate(lines)
                  if re.match(r"^(Listen to the tape|First listen)", line, re.I)), None)
    if instr is None:
        return None
    rest = re.sub(r"^.*?\bquestions?\b[.:：]?\s*", "", lines[instr], flags=re.I)
    question = re.split(r"[一-鿿]", rest)[0].strip()
    i = instr + 1
    if not question or re.fullmatch(r"[.。?？:：]*", question):
        while i < len(lines) and re.match(r"^[一-鿿]", lines[i]):
            i += 1
        if i < len(lines):
            question = lines[i]
            i += 1
    while i < len(lines) and re.match(r"^[一-鿿]", lines[i]) and (
        "听录音" in lines[i] or "回答" in lines[i] or "问题" in lines[i]
    ):
        i += 1
    end = len(lines)
    for j in range(i, len(lines)):
        if STOP.match(lines[j]):
            end = j
            break
    passage = [x for x in lines[i:end] if not re.fullmatch(r"\d+", x)]
    translation = []
    ti = next((j for j in range(end, len(lines)) if "参考译文" in lines[j]), None)
    if ti is not None:
        for j in range(ti + 1, len(lines)):
            if STOP.match(lines[j]):
                break
            translation.append(lines[j])
    return question, passage, translation


B1_ZH_103 = [
    "考试考得怎么样，理查德？",
    "还不错。我想我英语和数学及格了。题目很容易。",
    "英语和数学试卷对我来说不够容易。我希望我没有不及格。",
    "我能回答其中十六道题……但其余的我答不上来。它们对我来说太难了。",
    "法语考试太糟糕了，不是吗？／我讨厌法语考试。",
    "我肯定得了个低分。／哦，振作起来！",
    "也许我们考得还不算太差。我旁边那个人在试卷顶端写了自己的名字……他一个字都没写！",
]


def enrich_b1(data):
    blocks = lesson_blocks((ROOT / "新概念英语（第一册.md").read_text(encoding="utf-8"))
    parsed = {n: parse_b1_lesson(body) for n, body in blocks.items()}
    for chapter in data["chapters"]:
        n = chapter["l1"]
        if chapter.get("textHtml"):
            if n == 103 and "lt-zh" not in chapter["textHtml"]:
                zh = "".join(f"<p>{esc_text(x)}</p>" for x in B1_ZH_103)
                html = chapter["textHtml"].rstrip()
                if html.endswith("</div>"):
                    chapter["textHtml"] = html[:-6] + (
                        '<div class="lt-zh"><p class="lt-label">参考译文</p>' + zh + "</div></div>"
                    )
                    chapter["textPlain"] = (
                        chapter.get("textPlain", "") + " " + " ".join(B1_ZH_103)
                    ).strip()
            continue
        if parsed.get(n):
            question, passage, translation = parsed[n]
        elif n == 103:
            passage = []
            for line in chapter.get("tape") or []:
                if "→" in line or line.startswith("Could "):
                    break
                passage.append(line)
            question, translation = "", B1_ZH_103
        else:
            continue
        if not passage:
            continue
        en = "".join(f"<p>{esc_text(x)}</p>" for x in split_sentences(passage))
        zh = "".join(f"<p>{esc_text(x)}</p>" for x in split_sentences(translation))
        chapter["textHtml"] = (
            '<div class="lesson-text">'
            + (f'<p class="lt-q"><span>Q</span>{esc_text(question)}</p>' if question else "")
            + f'<div class="lt-en">{en}</div>'
            + (f'<div class="lt-zh"><p class="lt-label">参考译文</p>{zh}</div>' if zh else "")
            + "</div>"
        )
        chapter["textPlain"] = " ".join([question] + passage + translation)


def enrich_b3(data):
    md = (ROOT / "新概念英语 第三册.md").read_text(encoding="utf-8")
    mark = re.search(r"(?m)^#{1,6}\s*Lesson 5\b", md)
    end_mark = re.search(r"(?m)^#{1,6}\s*Lesson 6\b", md[mark.end():])
    body = md[mark.end(): mark.end() + end_mark.start()]
    start = body.index("报刊杂志的编辑常常")
    stop = body.index("#### Summary writing")
    paragraphs = [
        re.sub(r"\s*\n\s*", "", p).strip()
        for p in re.split(r"\n\s*\n", body[start:stop]) if p.strip()
    ]
    lesson = next((l for l in data["lessons"] if l["n"] == 5), None)
    if not lesson or '<details class="translation">' in lesson["html"]:
        return
    details = (
        '<details class="translation"><summary><span>参考译文</span>'
        '<span class="translation-en">TRANSLATION</span></summary>'
        '<div class="translation-body">'
        + "".join(f"<p>{esc_text(p)}</p>" for p in paragraphs)
        + "</div></details>"
    )
    needle = '</div></section><section class="sec sec-core">'
    if needle in lesson["html"]:
        lesson["html"] = lesson["html"].replace(
            needle, "</div>" + details + "</section>" + needle[len("</div></section>"):], 1)
        lesson["text"] = lesson["text"] + " " + " ".join(paragraphs)


def load_snapshot(name, extractor, enrich=None):
    DATA_DIR.mkdir(exist_ok=True)
    path = DATA_DIR / name
    refresh = "--refresh" in sys.argv
    if path.exists() and not refresh:
        return json.loads(path.read_text(encoding="utf-8"))
    data = extractor()
    if enrich:
        enrich(data)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return data


def first_sentence(text, limit=110):
    text = re.sub(r"\s+", " ", text or "").strip()
    match = re.search(r"(.+?[.!?])(\s|$)", text)
    sentence = match.group(1) if match else text
    return sentence if len(sentence) <= limit else sentence[:limit].rsplit(" ", 1)[0] + "…"


def main():
    b1 = load_snapshot("b1.json", extract_book1, enrich_b1)
    b2 = load_snapshot("b2.json", lambda: extract_const(ROOT / "新概念英语第二册-学习站.html"))
    b3 = load_snapshot("b3.json", lambda: extract_const(ROOT / "新概念英语第三册-批注版.html"), enrich_b3)
    b4 = load_snapshot("b4.json", lambda: extract_const(ROOT / "新概念英语第四册-学习站.html"))
    b4 = rewrite_links(b4, 4)

    chapters = b1["chapters"]
    for chapter in chapters:
        match = re.search(r'<div class="lt-en">(.*?)</div>', chapter.get("textHtml", ""), re.S)
        chapter["readText"] = strip_tags(match.group(1)) if match else ""
        if not chapter.get("focus") and chapter.get("frameworks"):
            first = chapter["frameworks"][0]
            chapter["focus"] = (first.get("namePlain") or strip_tags(first.get("nameHtml", ""))).strip()
        for key in ("textHtml", "textPlain", "readText"):
            if chapter.get(key):
                chapter[key] = re.sub(r"(?<=[A-Za-z]):(?=[A-Za-z])", " ", chapter[key])

    for lesson in b2["lessons"]:
        match = re.search(r'<div class="passage-en">(.*?)</div>', lesson["html"], re.S)
        lesson["readText"] = strip_tags(match.group(1)) if match else ""
        lesson["unitName"] = next((u["name"] for u in b2["units"] if lesson["n"] in u["lessons"]), "")

    for lesson in b3["lessons"]:
        match = re.search(r'<div class="passage">(.*?)</div>', lesson["html"], re.S)
        lesson["readText"] = strip_tags(match.group(1)) if match else ""
        lesson["unitName"] = next((u["name"] for u in b3["units"] if lesson["n"] in u["lessons"]), "")

    for lesson in b4["lessons"]:
        lesson["readText"] = " ".join(lesson["text"].get("passage", []))

    books = [
        {
            "id": 1, "roman": "I", **META[1],
            "span": "Lesson 1–144",
            "items": chapters, "stages": b1["stages"], "patterns": b1["patterns"],
            "glossary": b1["glossary"], "cheatsheet": b1["cheatsheet"], "docs": [],
            "specimen": first_sentence(chapters[0].get("readText", "")),
        },
        {
            "id": 2, "roman": "II", **META[2],
            "span": "Lesson 1–96",
            "items": b2["lessons"], "units": b2["units"], "docs": b2["docs"],
            "specimen": first_sentence(b2["lessons"][0].get("readText", "")),
        },
        {
            "id": 3, "roman": "III", **META[3],
            "span": "Lesson 1–60",
            "items": b3["lessons"], "units": b3["units"], "docs": b3["docs"],
            "specimen": first_sentence(b3["lessons"][0].get("readText", "")),
        },
        {
            "id": 4, "roman": "IV", **META[4],
            "span": "Lesson 1–48",
            "items": b4["lessons"], "units": b4["units"], "sheetHtml": b4["sheetHtml"],
            "docs": b4.get("docs", []),
            "specimen": first_sentence(b4["lessons"][0].get("readText", "")),
        },
    ]

    for book in books:
        book["total"] = len(book["items"])
        add_quizzes(book)

    data = {"books": books, "totalLessons": 144 + 96 + 60 + 48}
    blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", r"<\/")

    template = (SITE / "template.html").read_text(encoding="utf-8")
    style = (SITE / "style.css").read_text(encoding="utf-8")
    app = (SITE / "app.js").read_text(encoding="utf-8")
    output = (
        template.replace("__STYLE__", style)
        .replace("__DATA__", blob)
        .replace("__APP__", app)
    )
    OUT.write_text(output, encoding="utf-8")
    print(f"books: {len(books)}; lessons: {data['totalLessons']}")
    print(f"output: {OUT} ({OUT.stat().st_size / 1024 / 1024:.2f} MB)")


if __name__ == "__main__":
    main()
