"""Convert resume.html -> resume-gdocs.html, an import-friendly file for Google Docs.

Google Docs' HTML importer ignores flexbox and most modern CSS, so the print
stylesheet in resume.html would collapse. This emits the same content using only
constructs Docs imports reliably: inline font styles, <hr> rules, real <ul>/<li>
bullets, and a borderless 2-column table for the title/date rows.

Run: python scripts/resume_to_gdocs_html.py
Then in Google Docs: File > Open > Upload, and pick resume-gdocs.html
"""
import os
import re

from resume_to_docx import SRC, ResumeParser, tidy

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                   "resume-gdocs.html")

FONT = "Georgia, serif"
BODY = "10pt"
NAME = "20pt"
HEAD = "10.5pt"
LINK = "8.5pt"


def esc(t):
    return t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def runs_html(runs, link_size=LINK):
    out = []
    for text, bold, italic, href in runs:
        t = esc(text)
        if bold:
            t = "<b>%s</b>" % t
        if italic:
            t = "<i>%s</i>" % t
        if href:
            t = '<a href="%s" style="font-size:%s">%s</a>' % (esc(href), link_size, t)
        out.append(t)
    return "".join(out)


def build():
    parser = ResumeParser()
    with open(SRC, encoding="utf-8") as fh:
        parser.feed(fh.read())

    body = []
    open_list = False

    def close_list():
        nonlocal open_list
        if open_list:
            body.append("</ul>")
            open_list = False

    for kind, payload in parser.blocks:
        if kind == "row":
            close_list()
            parts = [q for q in (tidy(p) for p in payload) if q]
            if not parts:
                continue
            left = runs_html(parts[0])
            right = runs_html(parts[1]) if len(parts) > 1 else ""
            body.append(
                '<table border="0" cellpadding="0" cellspacing="0" width="100%%" '
                'style="border:none;border-collapse:collapse"><tr>'
                '<td style="border:none;padding:0"><b>%s</b></td>'
                '<td style="border:none;padding:0" align="right"><i>%s</i></td>'
                "</tr></table>" % (left, right)
            )
            continue

        runs = tidy(payload)
        if not runs:
            continue

        if kind == "li":
            if not open_list:
                body.append('<ul style="margin:0 0 0 18pt;padding:0">')
                open_list = True
            body.append('<li style="margin:0">%s</li>' % runs_html(runs))
            continue

        close_list()

        if kind == "h1":
            body.append('<p align="center" style="font-size:%s;letter-spacing:2px;'
                        'margin:0">%s</p>' % (NAME, runs_html(runs)))
        elif kind == "contact":
            line = []
            for run in runs:
                if run[0] == "\n":
                    if line:
                        body.append('<p align="center" style="margin:0">%s</p>'
                                    % runs_html(line, link_size=BODY))
                    line = []
                else:
                    # "|" separators are CSS-spaced in resume.html; re-space here
                    line.append((re.sub(r"\s*\|\s*", "  |  ", run[0]),)
                                + run[1:])
            if line:
                body.append('<p align="center" style="margin:0">%s</p>'
                            % runs_html(line, link_size=BODY))
        elif kind == "h2":
            # <hr> imports as a real horizontal rule; a CSS border on <p> does not
            body.append('<p style="font-size:%s;margin:10pt 0 0 0"><b>%s</b></p>'
                        '<hr style="margin:0">'
                        % (HEAD, esc("".join(t for t, _, _, _ in runs).upper())))
        elif kind == "sub":
            body.append('<p style="margin:5pt 0 0 0"><b><i>%s</i></b></p>'
                        % runs_html(runs))
        elif kind == "meta":
            body.append('<p style="margin:0"><i>%s</i></p>' % runs_html(runs))
        elif kind in ("summary", "skill"):
            body.append('<p style="margin:0">%s</p>' % runs_html(runs))

    close_list()

    html = (
        '<!doctype html>\n<html><head><meta charset="utf-8">'
        "<title>Ishant Bhoyar - Resume</title></head>\n"
        '<body style="font-family:%s;font-size:%s">\n%s\n</body></html>\n'
        % (FONT, BODY, "\n".join(body))
    )
    with open(OUT, "w", encoding="utf-8") as fh:
        fh.write(html)
    return OUT


if __name__ == "__main__":
    path = build()
    print("wrote", path, os.path.getsize(path), "bytes")
