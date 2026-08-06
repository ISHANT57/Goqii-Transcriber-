"""Convert resume.html -> Ishant_Bhoyar_Resume.docx (ATS-friendly Word file).

Single source of truth is resume.html, so the PDF and DOCX never drift.
Hyperlinks (contact line + per-project GitHub links) are emitted as real
w:hyperlink elements, so they stay clickable in Word and Google Docs.

Run: python scripts/resume_to_docx.py
"""
import os
import re
from html.parser import HTMLParser

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(HERE, "resume.html")
OUT = os.path.join(HERE, "Ishant_Bhoyar_Resume.docx")

FONT = "Georgia"
BODY_PT = 8.5
NAME_PT = 17
HEAD_PT = 9
LINK_PT = 7.5
RIGHT_TAB = Inches(7.5)  # Letter width 8.5" minus 0.5" margins each side

BLOCK_CLASSES = {"contact", "summary", "meta", "sub", "edu-line", "row"}

# A run is (text, bold, italic, href|None).


class ResumeParser(HTMLParser):
    """Flatten the resume HTML into (kind, runs) blocks."""

    def __init__(self):
        super().__init__()
        self.blocks = []
        self.stack = []
        self.runs = []
        self.parts = []
        self.kind = None
        self.bold = 0
        self.italic = 0
        self.href = None
        self.in_skills = 0

    def _flush(self):
        if self.kind and (self.runs or self.parts):
            if self.kind == "row":
                parts = self.parts + ([self.runs] if self.runs else [])
                self.blocks.append(("row", parts))
            else:
                self.blocks.append((self.kind, self.runs))
        self.kind, self.runs, self.parts = None, [], []

    def _open(self, kind):
        self._flush()
        self.kind = kind

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        cls = a.get("class", "")
        self.stack.append((tag, cls))

        if tag in ("b", "strong"):
            self.bold += 1
        elif tag in ("i", "em"):
            self.italic += 1
        elif tag == "a":
            self.href = a.get("href")
        elif tag == "h1":
            self._open("h1")
        elif tag == "h2":
            self._open("h2")
        elif tag == "li":
            self._open("li")
        elif tag == "br" and self.kind == "contact":
            self.runs.append(("\n", False, False, None))
        elif tag == "div" and "skills" in cls:
            self.in_skills += 1
        elif tag == "div" and self.in_skills and not cls:
            self._open("skill")
        elif tag == "span" and self.kind == "row" and "sep" not in cls:
            if self.runs:
                self.parts.append(self.runs)
                self.runs = []
        elif tag in ("div", "p"):
            for c in cls.split():
                if c in BLOCK_CLASSES:
                    self._open("row" if c in ("row", "edu-line") else c)
                    break

    def handle_endtag(self, tag):
        if tag in ("b", "strong"):
            self.bold = max(0, self.bold - 1)
        elif tag in ("i", "em"):
            self.italic = max(0, self.italic - 1)
        elif tag == "a":
            self.href = None
        elif tag in ("h1", "h2", "li", "p"):
            self._flush()
        elif tag == "div":
            cls = self.stack[-1][1] if self.stack else ""
            if "skills" in cls:
                self.in_skills = max(0, self.in_skills - 1)
            self._flush()
        if self.stack:
            self.stack.pop()

    def handle_data(self, data):
        if not self.kind:
            return
        text = re.sub(r"\s+", " ", data)
        if text.strip() or (self.runs and not self.runs[-1][0].endswith(" ")):
            self.runs.append((text, self.bold > 0, self.italic > 0, self.href))


def tidy(runs):
    runs = [r for r in runs if r[0]]
    if runs:
        runs[0] = (runs[0][0].lstrip(),) + runs[0][1:]
        runs[-1] = (runs[-1][0].rstrip(),) + runs[-1][1:]
    return [r for r in runs if r[0]]


def bottom_border(par):
    """Real paragraph border for section rules; a row of dashes would be read
    as content by ATS parsers."""
    pPr = par._p.get_or_add_pPr()
    bdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "6")
    bottom.set(qn("w:space"), "1")
    bottom.set(qn("w:color"), "000000")
    bdr.append(bottom)
    pPr.append(bdr)


def style_run(run, size, bold, italic, link):
    run.font.name = FONT
    run.font.size = Pt(LINK_PT if link and size == BODY_PT else size)
    run.bold = bold
    run.italic = italic
    if link:
        run.font.underline = True
        run.font.color.rgb = RGBColor(0, 0, 0)  # keep it print-safe, no blue


def add_link(par, url, text, size, bold, italic):
    """Append a genuine external hyperlink run."""
    r_id = par.part.relate_to(url, RT.HYPERLINK, is_external=True)
    node = OxmlElement("w:hyperlink")
    node.set(qn("r:id"), r_id)
    run = par.add_run(text)
    style_run(run, size, bold, italic, True)
    node.append(run._r)
    par._p.append(node)


def new_par(doc, before=0, after=0, spacing=0.97, align=None,
            indent=None, hanging=None):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.line_spacing = spacing
    if align is not None:
        p.alignment = align
    if indent is not None:
        pf.left_indent = Inches(indent)
    if hanging is not None:
        pf.first_line_indent = Inches(-hanging)
    return p


def emit(par, runs, size=BODY_PT, bold=False, italic=False):
    for text, b, i, href in runs:
        if href:
            add_link(par, href, text, size, b or bold, i or italic)
        else:
            style_run(par.add_run(text), size, b or bold, i or italic, False)


def build():
    parser = ResumeParser()
    with open(SRC, encoding="utf-8") as fh:
        parser.feed(fh.read())

    doc = Document()
    style = doc.styles["Normal"]
    style.font.name = FONT
    style.font.size = Pt(BODY_PT)
    style.element.rPr.rFonts.set(qn("w:eastAsia"), FONT)

    for s in doc.sections:
        s.top_margin = s.bottom_margin = Inches(0.5)
        s.left_margin = s.right_margin = Inches(0.5)

    for kind, payload in parser.blocks:
        if kind == "row":
            parts = [q for q in (tidy(p) for p in payload) if q]
            if not parts:
                continue
            p = new_par(doc, before=2.5)
            p.paragraph_format.tab_stops.add_tab_stop(RIGHT_TAB, WD_TAB_ALIGNMENT.RIGHT)
            emit(p, parts[0], bold=True)
            if len(parts) > 1:
                p.add_run("\t")
                emit(p, parts[1], italic=True)
            continue

        runs = tidy(payload)
        if not runs:
            continue

        if kind == "h1":
            p = new_par(doc, align=WD_ALIGN_PARAGRAPH.CENTER, after=1)
            emit(p, runs, size=NAME_PT)
        elif kind == "contact":
            line = []
            for text, b, i, href in runs:
                if text == "\n":
                    if line:
                        emit(new_par(doc, align=WD_ALIGN_PARAGRAPH.CENTER,
                                     spacing=1.0), line)
                    line = []
                else:
                    # "|" separators are CSS-spaced in the HTML; re-space here
                    line.append((re.sub(r"\s*\|\s*", "  |  ", text), b, i, href))
            if line:
                emit(new_par(doc, align=WD_ALIGN_PARAGRAPH.CENTER, spacing=1.0), line)
        elif kind == "h2":
            p = new_par(doc, before=6, after=2)
            emit(p, [(t.upper(), True, False, None) for t, _, _, _ in runs],
                 size=HEAD_PT)
            bottom_border(p)
        elif kind == "summary":
            emit(new_par(doc), runs)
        elif kind == "sub":
            emit(new_par(doc, before=3), runs, bold=True, italic=True)
        elif kind == "meta":
            emit(new_par(doc), runs, italic=True)
        elif kind == "li":
            p = new_par(doc, indent=0.16, hanging=0.16)
            emit(p, [("•  ", False, False, None)] + runs)
        elif kind == "skill":
            emit(new_par(doc, indent=0.16, hanging=0.16), runs)

    doc.save(OUT)
    return OUT


def slim_package(path):
    """Drop the python-docx template's legacy parts.

    stylesWithEffects (Word 2010), customXml and the docProps thumbnail are all
    optional. Word tolerates them; stricter importers (Google Docs, some ATS
    parsers) can reject the package outright. Removing them leaves a minimal,
    maximally-portable .docx.
    """
    import shutil
    import zipfile

    drop_prefixes = ("customXml/", "docProps/thumbnail")
    drop_exact = {"word/stylesWithEffects.xml"}

    src = zipfile.ZipFile(path)
    keep = [n for n in src.namelist()
            if not n.startswith(drop_prefixes) and n not in drop_exact]

    def clean_types(xml):
        # NB: ContentType values contain "/", so match on [^>] not [^/]
        for pat in (r'<Override PartName="/customXml/[^"]*"[^>]*/>',
                    r'<Override PartName="/word/stylesWithEffects\.xml"[^>]*/>',
                    r'<Default Extension="jpeg"[^>]*/>'):
            xml = re.sub(pat, "", xml)
        return xml

    def clean_rels(xml):
        # relationships pointing at parts we just removed
        return re.sub(r'<Relationship [^>]*Target="[^"]*'
                      r'(customXml/item1\.xml|thumbnail\.jpeg|stylesWithEffects\.xml)"[^>]*/>',
                      "", xml)

    tmp = path + ".tmp"
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as out:
        for name in keep:
            data = src.read(name)
            if name == "[Content_Types].xml":
                data = clean_types(data.decode("utf-8")).encode("utf-8")
            elif name.endswith(".rels"):
                data = clean_rels(data.decode("utf-8")).encode("utf-8")
            out.writestr(name, data)
    src.close()
    shutil.move(tmp, path)
    return path


if __name__ == "__main__":
    path = build()
    slim_package(path)
    print("wrote", path, os.path.getsize(path), "bytes")
