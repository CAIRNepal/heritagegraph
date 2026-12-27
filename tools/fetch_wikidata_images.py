#!/usr/bin/env python3
"""Freeze the main image (P18) of a list of Wikidata items, with its credit.

    python tools/fetch_wikidata_images.py QIDS.txt OUT.json

``QIDS.txt`` holds one Q-ID per line. The output holds, per item, the revision the
claim was read at and the Commons file with the licence and author its page states.
Left out, and counted under ``skipped``: items with no image, files that are not
photographs (SVG, PDF), files missing from Commons, files with no stated or a
non-free licence, and files that must be credited but name no author.
``apply_wikidata_images`` reads the result.
"""

from __future__ import annotations

import datetime as dt
import html
import json
import re
import sys
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import unquote

import requests

SPARQL = "https://query.wikidata.org/sparql"
COMMONS = "https://commons.wikimedia.org/w/api.php"
UA = {"User-Agent": "heritage-image-matcher/1.0 (python-requests)"}
FILE_PATH = "Special:FilePath/"
PHOTO_MIME = {"image/jpeg", "image/png", "image/tiff", "image/webp"}
NO_CREDIT_NEEDED = {"Public domain", "CC0", "No restrictions"}
FIELDS = "LicenseShortName|LicenseUrl|Artist|NonFree"


def post(url: str, data: dict) -> dict:
    for attempt in range(12):
        r = requests.post(
            url,
            data=data,
            headers={**UA, "Accept": "application/json"},
            timeout=75,
        )
        if r.status_code == 200 and "error" not in (body := r.json()):
            return body
        # Both services throttle anonymous clients: wait at least as long as asked.
        time.sleep(max(float(r.headers.get("Retry-After", 0)), min(2**attempt, 60)))
    raise SystemExit(f"{url} kept failing (last HTTP {r.status_code})")


def text(value: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", value or "")).strip()


def claims(qids: list[str]) -> dict[str, dict]:
    values = " ".join(f"wd:{q}" for q in qids)
    rows = post(
        SPARQL,
        {
            "format": "json",
            "query": f"SELECT ?i ?img ?v WHERE {{ VALUES ?i {{ {values} }} "
            "?i wdt:P18 ?img ; schema:version ?v }",
        },
    )["results"]["bindings"]
    out: dict[str, dict] = {}
    for row in rows:
        url = row["img"]["value"]
        if FILE_PATH not in url:  # "unknown value"
            continue
        qid = row["i"]["value"].rsplit("/", 1)[1]
        name = unquote(url.split(FILE_PATH, 1)[1]).replace("_", " ")
        # Several equally ranked images: take the first by name, so runs agree.
        if qid not in out or name < out[qid]["file"]:
            out[qid] = {"file": name, "revision": int(row["v"]["value"])}
    return out


def credits(names: list[str]) -> dict[str, dict | str]:
    """``{file name: media entry, or the reason it is left out}``."""
    query = post(
        COMMONS,
        {
            "action": "query",
            "format": "json",
            "maxlag": 5,
            "titles": "|".join(f"File:{n}" for n in names),
            "prop": "imageinfo",
            "iiprop": "url|mime|extmetadata",
            "iiextmetadatafilter": FIELDS,
            "iiurlwidth": 1600,
        },
    )["query"]
    asked = {n["to"]: n["from"] for n in query.get("normalized", [])}
    out: dict[str, dict | str] = {}
    for page in query["pages"].values():
        title = page["title"]
        key = asked.get(title, title).removeprefix("File:")
        info = (page.get("imageinfo") or [None])[0]
        if not info:
            out[key] = "missing_on_commons"
            continue
        meta = {k: text(v.get("value", "")) for k, v in info["extmetadata"].items()}
        if info["mime"] not in PHOTO_MIME:
            out[key] = "not_a_photograph"
        elif (
            not meta.get("LicenseShortName")
            or meta.get("NonFree", "").lower() == "true"
        ):
            out[key] = "no_free_licence"
        else:
            out[key] = {
                "url": (info.get("thumburl") or info["url"]).split("?")[0],
                "file": title.removeprefix("File:"),
                "descriptionUrl": info["descriptionurl"],
                "license": meta["LicenseShortName"],
                "licenseUrl": meta.get("LicenseUrl", ""),
                "artist": re.sub(r"\s+", " ", meta.get("Artist", ""))[:300],
                "source": "Wikimedia Commons",
                "retrieved": dt.date.today().isoformat(),
            }
    return out


def clean(entry: dict) -> dict:
    """Use the image host the sites allow, and undo Commons' doubled unknown author."""
    return {
        **entry,
        "url": entry["url"].replace(
            "https://thumb.wikimedia.org/", "https://upload.wikimedia.org/", 1
        ),
        "artist": entry["artist"].replace(
            "Unknown authorUnknown author", "Unknown author"
        ),
    }


def batched(items: list, size: int) -> list[list]:
    return [items[i : i + size] for i in range(0, len(items), size)]


def main(qids_file: str, out_file: str) -> None:
    lines = Path(qids_file).read_text(encoding="utf-8").split()
    qids = sorted({q for q in lines if re.fullmatch(r"Q[1-9]\d*", q)})
    found: dict[str, dict] = {}
    media: dict[str, dict | str] = {}
    with ThreadPoolExecutor(3) as pool:
        for part in pool.map(claims, batched(qids, 500)):
            found.update(part)
    names = sorted({c["file"] for c in found.values()})
    # Commons answers 429 to parallel requests, so one at a time. Progress is kept
    # beside the output, so an interrupted run resumes where it stopped.
    partial = Path(out_file + ".partial")
    if partial.is_file():
        media = json.loads(partial.read_text(encoding="utf-8"))
    for part in batched([n for n in names if n not in media], 50):
        media.update(credits(part))
        partial.write_text(json.dumps(media, ensure_ascii=False), encoding="utf-8")
        print(f"{len(media)}/{len(names)} files", flush=True)
        time.sleep(1)
    skipped = Counter(no_image_on_item=len(qids) - len(found))
    items = {}
    for qid, claim in sorted(found.items()):
        entry = media.get(claim["file"], "missing_on_commons")
        if isinstance(entry, str):
            skipped[entry] += 1
        elif not entry["artist"] and entry["license"] not in NO_CREDIT_NEEDED:
            skipped["credit_required_but_no_author_stated"] += 1
        else:
            items[qid] = {"revision": claim["revision"], "media": clean(entry)}
    result = {
        "retrieved": dt.date.today().isoformat(),
        "method": "Wikidata P18 (best rank) of the item the record was imported from",
        "asked": len(qids),
        "skipped": dict(skipped),
        "items": items,
    }
    Path(out_file).write_text(
        json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )
    partial.unlink(missing_ok=True)
    print(f"{len(items)} of {len(qids)} items have a usable image; {dict(skipped)}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
