#!/usr/bin/env python3
"""Freeze one openly licensed photograph per DANAM monument, from heidICON.

    python tools/fetch_heidicon_images.py CODES.json OUT.json

``CODES.json`` maps a record's source IRI to its DANAM code (``hg:danamCode``), the
code heidICON (Heidelberg University Library) puts in every file name of that
monument: ``LAL2400_P_20201106_04`` is a photograph (``P``) of ``LAL2400``, and ``H`` is
an older or outside photograph. The code is the whole match; names are never compared
to find a photograph.

Kept only: photographs of the monument itself (not ``LAL2400-003``, a part of it),
marked CC0 or CC BY-SA 4.0 on the file, that name a rights holder. A plain "view
from" of the whole monument is preferred, then the newest. A code used by more than
one record is left out. ``apply_record_images`` reads the result.
"""

from __future__ import annotations

import datetime as dt
import json
import re
import sys
import threading
import time
import unicodedata
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from difflib import SequenceMatcher
from pathlib import Path

import requests

API = "https://heidicon.ub.uni-heidelberg.de/api/v1/"
PAGE = "https://heidicon.ub.uni-heidelberg.de/detail/"
UA = "heritage-image-matcher/1.0 (python-requests)"
SOURCE = "heidICON, Nepal Heritage Documentation Project"
# heidICON's own licence records, by UUID.
LICENCES = {
    "49ee6e95-2174-4f56-8ce6-784447162e48": (
        "CC0 1.0",
        "https://creativecommons.org/publicdomain/zero/1.0/",
    ),
    "07e592fb-b827-47fd-8c0e-15efd72ab7df": (
        "CC BY-SA 4.0",
        "https://creativecommons.org/licenses/by-sa/4.0/",
    ),
}
VIEW = re.compile(r"^(aerial )?view (from|towards|of)\b", re.I)
PARTIAL = re.compile(
    r"\b(detail|inscription|statue|image of|sculpture|sanctum|altar|interior|inside|"
    r"door\w*|window\w*|torana\w*|tympanum|strut\w*|pillar\w*|roof|pinnacle|gajura|"
    r"bell|plinth|steps|entrance|wall|damaged|drawing|plan|map|section|ceiling|"
    r"relief|painting|niche|spout\w*|li[nṅ]ga\w*|floor|column\w*|ritual|priest|"
    r"construction|renovation|during|festival|carving\w*|lion\w*)\b",
    re.I,
)
SCOPES = ("whole monument", "monument", "part of monument", "undescribed")
WORKERS = 3
_local = threading.local()


def client() -> tuple[requests.Session, str]:
    """One anonymous heidICON session per thread."""
    if not hasattr(_local, "session"):
        session = requests.Session()
        session.headers["User-Agent"] = UA
        token = session.get(API + "session", timeout=30).json()["token"]
        session.post(
            API + "session/authenticate",
            params={"token": token, "method": "anonymous"},
            timeout=30,
        ).raise_for_status()
        _local.session = (session, token)
    return _local.session


def search(code: str, group: str) -> list[dict]:
    """The published files whose name holds ``CODE_P`` or ``CODE_H``."""
    body = {
        "objecttypes": ["ressourcen"],
        "format": "long",
        "limit": 200,
        "search": [
            {
                "type": "match",
                "mode": "fulltext",
                "string": f"{code}_{group}",
                "phrase": True,
                "fields": ["ressourcen.res_kommentar_intern"],
                "bool": "must",
            }
        ],
    }
    for attempt in range(6):
        try:
            session, token = client()
            r = session.post(
                API + "search", params={"token": token}, json=body, timeout=90
            )
            if r.status_code == 200:
                return r.json()["objects"]
            wait = float(r.headers.get("Retry-After", 0))
        except (requests.RequestException, ValueError):
            wait = 0
        _local.__dict__.clear()  # the session may have expired
        time.sleep(max(wait, 2**attempt))
    raise SystemExit(f"heidICON kept failing for {code}")


def describe(res: dict) -> str:
    text = res.get("res_beschreibung") or {}
    value = text.get("en-US") or text.get("de-DE") or ""
    if "4.0 License" in value:  # some files hold the site's licence notice instead
        return ""
    return re.sub(r"\s+", " ", value).strip()


def candidate(code: str, obj: dict) -> dict | str:
    """The file reduced to what a record needs, or why it cannot be used."""
    res = obj["ressourcen"]
    name = res.get("res_kommentar_intern") or ""
    if not re.match(rf"{re.escape(code)}_[PH](_|$)", name):
        return "part_of_monument"
    relation = (res.get("res_relationstyp") or "").lower()
    if relation and relation != "architekturfotografie":
        return "not_a_view_of_the_building"
    licence = LICENCES.get((res.get("res_lizenz") or {}).get("_uuid", ""))
    if not licence:
        return "no_open_licence"
    holder = re.sub(r"\s+", " ", res.get("res_rechteinhaber") or "").strip()
    if not holder:
        return "no_rights_holder"
    asset = (res.get("asset") or [{}])[0]
    preview = (asset.get("versions") or {}).get("preview") or {}
    if preview.get("class") != "image" or preview.get("status") != "done":
        return "no_web_image"
    parts = [p.strip() for p in describe(res).split(",") if p.strip()]
    rest = [p for p in parts[1:] if not VIEW.match(p)]
    has_view = any(VIEW.match(p) for p in parts[1:])
    if not parts:
        scope = 3  # the code says which monument, nothing says which part
    elif has_view and not rest:
        scope = 0  # the whole monument
    elif not PARTIAL.search(" ".join(rest)):
        scope = 1
    else:
        scope = 2
    return {
        "scope": scope,
        "date": ((res.get("res_datierung_norm") or {}).get("from") or "")[:10],
        "file": name,
        "title": normalise(parts[0]) if parts else "",
        "description": describe(res),
        "url": preview["url"],
        "page": f"{PAGE}{obj['_system_object_id']}",
        "artist": holder[:300],
        "licence": licence,
        "landscape": (preview.get("width") or 0) >= (preview.get("height") or 0),
    }


def normalise(text: str) -> str:
    plain = unicodedata.normalize("NFKD", text.casefold())
    return "".join(c for c in plain if c.isalnum())


def choose(code: str, objects: list[dict]) -> dict | str:
    found = [candidate(code, o) for o in objects]
    usable = [f for f in found if isinstance(f, dict)]
    if not usable:
        reasons = Counter(f for f in found if isinstance(f, str))
        return reasons.most_common(1)[0][0] if reasons else "no_photograph"
    # A title unlike the monument's usual one is an event or a neighbour.
    titles = Counter(f["title"] for f in usable if f["title"])
    if titles:
        usual = titles.most_common(1)[0][0]
        for f in usable:
            alike = SequenceMatcher(None, f["title"], usual).ratio()
            if f["title"] and alike < 0.6:
                f["scope"] = 2
    usable.sort(key=lambda f: f["file"])
    usable.sort(key=lambda f: (f["landscape"], f["date"]), reverse=True)
    return min(usable, key=lambda f: f["scope"])


def pick_for(code: str) -> dict | str:
    """The best current photograph, else the best one of either group."""
    objects = search(code, "P")
    pick = choose(code, objects)
    if isinstance(pick, dict) and pick["scope"] == 0:
        return pick
    return choose(code, objects + search(code, "H"))


def entry(code: str, f: dict, today: str) -> dict:
    licence, licence_url = f["licence"]
    caption = f'"{f["description"]}"' if f["description"] else "no caption on the file"
    return {
        "scope": SCOPES[f["scope"]],
        "description": f["description"],
        "date": f["date"],
        "media": {
            "url": f["url"],
            "file": f["file"],
            "descriptionUrl": f["page"],
            "license": licence,
            "licenseUrl": licence_url,
            "artist": f["artist"],
            "source": SOURCE,
            "retrieved": today,
        },
        "citation": (
            f"heidICON {f['page']}, found by DANAM code {code}: "
            f"{caption} ({f['file']}) by {f['artist']}, {licence}, "
            f"Nepal Heritage Documentation Project, retrieved {today}."
        ),
    }


def main(codes_file: str, out_file: str) -> None:
    codes: dict[str, str] = json.loads(Path(codes_file).read_text(encoding="utf-8"))
    uses = Counter(codes.values())
    partial = Path(out_file + ".partial")
    chosen: dict[str, dict | str] = {}
    if partial.is_file():
        chosen = json.loads(partial.read_text(encoding="utf-8"))
    todo = sorted(c for c, n in uses.items() if n == 1 and c not in chosen)
    with ThreadPoolExecutor(WORKERS) as pool:
        for i in range(0, len(todo), 30):
            batch = todo[i : i + 30]
            chosen.update(zip(batch, pool.map(pick_for, batch)))
            partial.write_text(json.dumps(chosen, ensure_ascii=False), encoding="utf-8")
            print(f"{len(chosen)}/{len(uses)} codes", flush=True)
    today = dt.date.today().isoformat()
    items, skipped = {}, {}
    for iri, code in sorted(codes.items()):
        pick = chosen.get(code, "code_used_by_several_records")
        if isinstance(pick, str):
            skipped[iri] = {"code": code, "reason": pick}
        else:
            items[iri] = {"code": code, **entry(code, pick, today)}
    result = {
        "retrieved": today,
        "method": "DANAM code of the record equals the code in the heidICON file name",
        "asked": len(codes),
        "skipped": skipped,
        "items": items,
    }
    Path(out_file).write_text(
        json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )
    partial.unlink(missing_ok=True)
    print(
        f"{len(items)} of {len(codes)} records have a photograph;",
        dict(Counter(i["scope"] for i in items.values())),
        dict(Counter(s["reason"] for s in skipped.values())),
    )


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
