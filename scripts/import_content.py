"""Convert the Primora module sheet (Markdown) into portal content: db/seed_content.sql.
Usage: python3 scripts/import_content.py /path/to/modules
Re-running regenerates the file; loading it upserts tiers, modules and pages."""
import json, re, secrets, subprocess, sys, pathlib

SRC = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/home/claude/primora/modules")
OUT = pathlib.Path(__file__).resolve().parent.parent / "db" / "seed_content.sql"

SECTION_KEYS = [
    ("why this module exists", "why", "Why this module exists", "all"),
    ("learning outcomes", "outcomes", "Learning outcomes", "all"),
    ("core lesson", "lesson", "Core lesson", "all"),
    ("worked example", "example", "Worked example", "all"),
    ("step-by-step activities", "activities", "Step-by-step activities", "all"),
    ("track adaptations", "tracks", "Track adaptations", "all"),
    ("research copilot", "copilot", "How Compass helps in this module", "all"),
    ("resources", "resources", "Resources", "all"),
    ("deliverable", "deliverable", "Deliverable and submission", "all"),
    ("quality gate", "quality_gate", "How stars are awarded", "all"),
    ("mentor and reviewer notes", "reviewer_notes", "Reviewer notes", "staff"),
    ("what the gate tests", "why", "What the gate tests", "all"),
    ("format and timing", "activities", "Format and timing", "all"),
    ("gate rubric", "gate_rubric", "Gate rubric", "all"),
    ("oral defense question bank", "question_bank", "Oral defense question bank", "staff"),
    ("outcomes", "gate_outcomes", "Outcomes and retakes", "all"),
]

LIST_ITEM = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s")

def fix_lists(md: str) -> str:
    """Pandoc only starts a list after a blank line; the sheet often puts '- item' straight under a '**Heading**' line."""
    out = []
    for line in md.split("\n"):
        prev = out[-1] if out else ""
        if (LIST_ITEM.match(line) and not line.startswith(" ") and prev.strip() and not LIST_ITEM.match(prev)
                and not prev.startswith((" ", "|", "#", ">"))):
            out.append("")
        out.append(line)
    return "\n".join(out)

# Notes to the content writers that must never reach students.
WRITER_NOTES = [
    (r"<li>[^<]*?Video: mentor to add[^<]*</li>\s*", ""),
    (r"\s*\((?:see )?brief B(?:, (?:section )?[\d.]+)?\)", ""),
    (r"\s*Video: Primora reviewers to add[^.<]*\.", ""),
    (r"; link: mentor to add after checking\.", "; ask your mentor for the current link."),
    (r" were added after the student test run and must be checked", " must be checked"),
    (r"\s*\(The first draft of this sheet said[^)]*\)", ""),
]

def clean_notes(html: str) -> str:
    for pat, rep in WRITER_NOTES:
        html = re.sub(pat, rep, html)
    return html

def md_to_html(md: str, staff: bool = False) -> str:
    md = fix_lists(md.replace("—", ", ").replace("–", " to "))
    r = subprocess.run(["pandoc", "-f", "markdown+pipe_tables+autolink_bare_uris-tex_math_dollars", "-t", "html5", "--wrap=none"],
                       input=md, capture_output=True, text=True, check=True)
    html = r.stdout
    html = re.sub(r'<a href="(https?://[^"]+)"', r'<a href="\1" target="_blank" rel="noopener"', html)
    return html if staff else clean_notes(html)

def inline(s: str) -> str:
    return re.sub(r"\*\*(.+?)\*\*", r"\1", s).replace("\\", "").strip()

def parse_table(lines):
    rows = []
    for ln in lines:
        ln = ln.strip()
        if not ln.startswith("|"):
            break
        cells = [c.strip() for c in ln.strip("|").split("|")]
        if all(re.fullmatch(r":?-{2,}:?", c) for c in cells if c):
            continue
        rows.append(cells)
    return rows

def first_table(md: str):
    lines = md.splitlines()
    for i, ln in enumerate(lines):
        if ln.strip().startswith("|"):
            return parse_table(lines[i:])
    return []

def split_on(md: str, prefix: str):
    parts, cur, title = [], [], None
    for ln in md.splitlines():
        if ln.startswith(prefix) and not ln.startswith(prefix + "#"):
            parts.append((title, "\n".join(cur)))
            title, cur = ln[len(prefix):].strip(), []
        else:
            cur.append(ln)
    parts.append((title, "\n".join(cur)))
    return parts

def section_meta(title: str):
    t = title.lower()
    for pref, key, nice, aud in SECTION_KEYS:
        if t.startswith(pref):
            return key, nice, aud
    return re.sub(r"[^a-z0-9]+", "_", t).strip("_")[:40], title, "all"

def rubric_from(md: str):
    rows = first_table(md)
    if len(rows) < 2:
        return {"criteria": []}
    header = rows[0]
    crit = []
    for r in rows[1:]:
        if len(r) >= 2 and r[0]:
            crit.append({"name": inline(r[0]), "levels": [inline(c) for c in r[1:5]]})
    return {"levels": [inline(h) for h in header[1:5]], "criteria": crit}

def build_module(tier, pos, h2, body):
    # code and kind
    m = re.match(r"(C\d+|N\d+)\s*·\s*(.+)", h2)
    if m:
        code, title, kind = m.group(1), m.group(2).strip(), "module"
    elif h2.startswith("★★"):
        code, title, kind = "STAR", h2.replace("★", "").strip(), "info"
    elif h2.startswith("★"):
        g = re.match(r"★\s*Star Gate (\d)\s*·\s*(.+)", h2)
        code, title, kind = f"GATE{g.group(1)}", f"Star Gate {g.group(1)}: {g.group(2).strip()}", "gate"
    else:
        code, title, kind = "WELCOME", h2.strip(), "info"
    chunks = split_on(body, "### ")
    intro_md = chunks[0][1]
    meta = []
    table = first_table(intro_md)
    if table and table[0] and all(c == "" for c in table[0]):
        table = table[1:]
    if table and len(table[0]) == 2:
        meta = [{"label": inline(a), "value": inline(b)} for a, b in table]
        intro_md = re.sub(r"(?ms)^\|.*?(?=\n[^|]|\Z)", "", intro_md, count=1)
    sections, rubric = [], {"criteria": []}
    if intro_md.strip():
        sections.append({"key": "overview", "title": "Overview", "html": md_to_html(intro_md), "audience": "all"})
    for st, smd in chunks[1:]:
        key, nice, aud = section_meta(st)
        if kind == "info":
            key, nice, aud = re.sub(r"[^a-z0-9]+", "_", st.lower()).strip("_")[:40], st, "all"
        if key in ("quality_gate", "gate_rubric"):
            rubric = rubric_from(smd)
        base, n = key, 2
        while any(s["key"] == key for s in sections):
            key = f"{base}_{n}"; n += 1
        sections.append({"key": key, "title": nice, "html": md_to_html(smd, aud == "staff"), "audience": aud})
    arc = next((x["value"].split("·")[-1].strip() for x in meta if x["label"].lower().startswith("tier and arc")), "")
    summary = next((x["value"] for x in meta if x["label"].lower() == "deliverable"), "")
    stars = 3 if kind == "module" else 0
    return {"id": f"{tier}.{code}", "tier_id": tier, "code": code, "position": pos, "kind": kind, "arc": arc,
            "title": title, "summary": summary[:400], "meta": meta, "sections": sections, "rubric": rubric,
            "stars_available": stars}

def tier_modules(tier, files, intro_file):
    mods, pos = [], 0
    intro = (SRC / intro_file).read_text()
    for h2, body in split_on(intro, "## ")[1:]:
        m = build_module(tier, pos, h2, body); m["code"] = "WELCOME"; m["id"] = f"{tier}.WELCOME"; m["kind"] = "info"
        m["title"] = "Welcome: " + h2.split(":")[0].strip()
        mods.append(m); pos += 1
    for f in files:
        for h2, body in split_on((SRC / f).read_text(), "## ")[1:]:
            if not h2:
                continue
            mods.append(build_module(tier, pos, h2, body)); pos += 1
    return mods

def page_from(file, slug, title, audience, position):
    md = (SRC / file).read_text()
    md = re.sub(r"^# .*\n", "", md, count=1)
    return {"slug": slug, "title": title, "html": md_to_html(md, audience == "staff"), "audience": audience, "position": position}

def q(obj):
    s = json.dumps(obj, ensure_ascii=False)
    tag = "j" + secrets.token_hex(5)
    return f"${tag}${s}${tag}$::jsonb"

def main():
    tiers = [
        {"id": "constellation", "name": "Constellation", "position": 3, "pass_stars": 20,
         "tagline": "From a broad idea to fixed coordinates",
         "description": "Turn a broad research idea into one narrow, answerable, constrained question with a framework and a tested plan."},
        {"id": "northstar", "name": "North Star", "position": 4, "pass_stars": 20,
         "tagline": "From a plan to a published, defended piece of research",
         "description": "Execute your study with a mentor, write it up, and submit it to a legitimate venue."},
    ]
    mods = tier_modules("constellation", ["11_constellation_C1_C5.md", "12_constellation_C6_C10.md"], "10_constellation_intro.md")
    mods += tier_modules("northstar", ["21_northstar_N1_N5.md", "22_northstar_N6_N10.md"], "20_northstar_intro.md")
    pages = [
        page_from("00_overview.md", "program-guide", "Program guide", "all", 1),
        page_from("30_appendix_worksheet.md", "narrowing-worksheet", "Narrowing Worksheet", "all", 2),
        page_from("32_appendix_quality.md", "stars-and-integrity", "Stars, reviews and integrity", "all", 3),
        page_from("33_appendix_resources.md", "resource-library", "Resource library", "all", 4),
        page_from("31_appendix_ai.md", "ai-plan", "Compass: AI design notes", "staff", 5),
        page_from("34_appendix_testrun.md", "test-run", "Curriculum test run", "staff", 6),
    ]
    out = ["-- Generated by scripts/import_content.py. Safe to re-run (upserts).", "begin;"]
    for t in tiers:
        out.append(f"insert into public.tiers(id,name,position,tagline,description,pass_stars) select x->>'id',x->>'name',(x->>'position')::int,"
                   f"x->>'tagline',x->>'description',(x->>'pass_stars')::int from (select {q(t)} x) s "
                   f"on conflict (id) do update set name=excluded.name, tagline=excluded.tagline, description=excluded.description;")
    for m in mods:
        out.append(f"insert into public.modules(id,tier_id,code,position,kind,arc,title,summary,meta,sections,rubric,stars_available) "
                   f"select x->>'id',x->>'tier_id',x->>'code',(x->>'position')::int,x->>'kind',x->>'arc',x->>'title',x->>'summary',"
                   f"x->'meta',x->'sections',x->'rubric',(x->>'stars_available')::int from (select {q(m)} x) s "
                   f"on conflict (id) do update set code=excluded.code, position=excluded.position, kind=excluded.kind, arc=excluded.arc, "
                   f"title=excluded.title, summary=excluded.summary, meta=excluded.meta, sections=excluded.sections, rubric=excluded.rubric, "
                   f"stars_available=excluded.stars_available, updated_at=now();")
    for p in pages:
        out.append(f"insert into public.pages(slug,title,html,audience,position) select x->>'slug',x->>'title',x->>'html',x->>'audience',"
                   f"(x->>'position')::int from (select {q(p)} x) s on conflict (slug) do update set title=excluded.title, html=excluded.html, "
                   f"audience=excluded.audience, position=excluded.position;")
    out.append("commit;")
    OUT.write_text("\n".join(out), encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB): {len(mods)} modules, {len(pages)} pages")
    for m in mods:
        print(f"  {m['id']:<26} {m['kind']:<7} sections={len(m['sections']):<3} rubric={len(m['rubric']['criteria'])} arc={m['arc'][:25]}")

if __name__ == "__main__":
    main()
