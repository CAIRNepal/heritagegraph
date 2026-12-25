"""Finding, reading and writing records."""

from __future__ import annotations

import csv
import io
import json
import webbrowser
from pathlib import Path

import typer

from ..client.http import Client, segment
from ..core import errors, prompts
from ..core.errors import HgError
from ..core.output import emit, note
from . import names, refs
from .operations import parse_pairs, perform, read_body, read_text

HG_NS = "https://cair-nepal.org/heritagegraph/"
GAP_PREDICATES = {
    "coordinates": "<http://www.opengis.net/ont/geosparql#asWKT>|<http://www.cidoc-crm.org/cidoc-crm/P168_place_is_defined_by>",
    "status": f"<{HG_NS}existenceStatus>",
    "style": f"<{HG_NS}hasArchitecturalStyle>",
    "location": "<http://www.cidoc-crm.org/cidoc-crm/P55_has_current_location>",
    "date": "<http://www.cidoc-crm.org/cidoc-crm/P108i_was_produced_by>",
}
CLASSES = {
    "structure": HG_NS + "ArchitecturalStructure",
    "monument": HG_NS + "BuddhistMonument",
    "festival": HG_NS + "Festival",
    "deity": HG_NS + "Deity",
    "guthi": HG_NS + "Guthi",
    "ritual": HG_NS + "RitualEvent",
    "person": "http://www.cidoc-crm.org/cidoc-crm/E21_Person",
}


def web_url(client: Client, path: str) -> str:
    """The curator app page. ``HG_WEB_URL`` wins; else the API host without ``api.``."""
    import os

    base = os.environ.get("HG_WEB_URL") or client.host.replace("://api.", "://")
    if "localhost:8000" in base or "127.0.0.1:8000" in base:
        base = "http://localhost:3000"
    return base.rstrip("/") + path


def search(
    text: list[str] = typer.Argument(None, help="Words to look for."),
    kind: str = typer.Option("", "--kind"),
    category: str = typer.Option("", "--category"),
    place: str = typer.Option("", "--place"),
    type_: str = typer.Option("", "--type"),
    period: str = typer.Option("", "--period"),
    year_from: str = typer.Option("", "--from"),
    year_to: str = typer.Option("", "--to"),
    page: int = typer.Option(1, "--page"),
    limit: int = typer.Option(24, "--limit", "-L"),
):
    """Ranked search over published records."""
    params = {"q": " ".join(text or []), "kind": kind, "category": category, "place": place, "type": type_,
              "period": period, "from": year_from, "to": year_to, "page": page, "page_size": limit}  # fmt: skip
    data = Client().get("search/", params={k: v for k, v in params.items() if v != ""})
    emit("search", data, next_step="hg record view <ref>" if data.get("results") else "")


def match_name(client: Client, name: str, *, kind: str = "", place: str = "", limit: int = 5) -> list[dict]:
    """Published records that may be ``name``, best first, with the reason."""
    found: dict[str, dict] = {}
    for query in names.queries(name):
        params = {"q": query[:80], "page_size": 15}
        if kind:
            params["kind"] = kind
        for hit in client.get("search/", params=params).get("results", []):
            found.setdefault(hit["ref"], hit)
    ranked = []
    for hit in found.values():
        labels = [hit.get("title") or "", hit.get("matched_label") or ""]
        score = max(names.similarity(name, label) for label in labels if label)
        if score < 0.6:
            continue
        reasons = ["same name after spelling is normalised" if score >= 1 else "similar name"]
        text = names.plain(json.dumps(hit.get("facets") or {}, ensure_ascii=False))
        if place and names.plain(place) in text:
            score, reasons = min(1.0, score + 0.05), [*reasons, f"same place ({place})"]
        ranked.append({"ref": hit["ref"], "kind": hit.get("kind"), "title": hit.get("title"),
                       "score": round(score, 2), "reasons": reasons, "url": hit.get("url")})  # fmt: skip
    return sorted(ranked, key=lambda r: -r["score"])[:limit]


def find(
    name: list[str] = typer.Argument(None, help="A name, in any spelling or script."),
    kind: str = typer.Option("", "--kind"),
    place: str = typer.Option("", "--near", help="Place name that should agree."),
    file: str = typer.Option("", "--file", help="CSV with a name column (and optional kind, place)."),
    limit: int = typer.Option(5, "--limit", "-L"),
):
    """Is this already in the graph? Matches names; a match is a suggestion, not proof."""
    client = Client()
    kind = refs.kind_of(kind) if kind else ""

    def matched(wanted: list[dict]) -> list[list[dict]]:
        """Scored by the server; an older server without it is matched from search."""
        try:
            found = []
            for start in range(0, len(wanted), 100):
                body = {"names": wanted[start : start + 100], "limit": min(max(limit, 1), 10)}
                found += [r["candidates"] for r in client.post("search/match/", json=body)["results"]]
            return found
        except HgError as exc:
            if exc.exit_code != errors.NOT_FOUND:
                raise
            return [match_name(client, w["name"], kind=w.get("kind", ""), place=w.get("place", ""), limit=limit)
                    for w in wanted]  # fmt: skip

    if file:
        rows = list(csv.DictReader(io.StringIO(read_text(file))))
        if not rows or "name" not in rows[0]:
            raise errors.usage(f"{file} needs a 'name' column.")
        rows = [r for r in rows if r.get("name")]
        wanted = [{"name": r["name"], "kind": r.get("kind") or kind, "place": r.get("place") or place} for r in rows]
        data = [{"name": w["name"], "matches": m} for w, m in zip(wanted, matched(wanted), strict=False)]
        emit("find.batch", data)
        return
    if not name:
        raise errors.usage("Give a name, or --file.")
    text = " ".join(name)
    matches = matched([{"name": text, "kind": kind, "place": place}])[0]
    emit("find", {"name": text, "results": matches, "note": "Not found does not mean absent."})


def record_list(
    kind: str = typer.Argument(..., help="For example structure, deity, festival."),
    query: str = typer.Option("", "--query", "-q"),
    mine: bool = typer.Option(False, "--mine", help="Use the signed-in list, including your drafts."),
    limit: int = typer.Option(20, "--limit", "-L"),
    everything: bool = typer.Option(False, "--all"),
    param: list[str] = typer.Option([], "--param", "-p"),
):
    """List records of one type."""
    key = refs.kind_of(kind)
    params = parse_pairs(param, label="--param")
    if query:
        params["search"] = query
    client = Client()
    path = f"cidoc/{refs.COLLECTIONS[key]}/"
    if mine:
        params["contributor"] = client.get("data/user/me/").get("username", "")
    data = client.paginate(path, params={**params, "limit": limit}, limit=0 if everything else limit) \
        if everything else client.get(path, params={**params, "limit": limit})  # fmt: skip
    emit("record.list", data)


def record_view(
    ref: str = typer.Argument(..., help="structure/72, hg-structure-72, Q123 or a page address."),
    web: bool = typer.Option(False, "--web", help="Open in the browser."),
    draft: bool = typer.Option(False, "--private", help="Read your own unpublished row."),
):
    """Show one record."""
    target = refs.parse(ref)
    client = Client()
    if web:
        url = web_url(client, f"/records/{target.kind}/{target.token}" if target.kind else f"/heritage/{target.token}")
        webbrowser.open(url)
        emit("record.view", {"url": url})
        return
    if draft:
        data = client.get(_typed(target))
    else:
        try:
            data = client.get(f"cidoc/public/records/{segment(target.public)}/")
        except HgError as exc:
            if exc.exit_code != errors.NOT_FOUND or not (client.token and target.kind):
                raise
            note("Not published; showing your signed-in view.")
            data = client.get(_typed(target))
    emit("record.view", data)


def _typed(target: refs.Ref) -> str:
    if not target.kind:
        raise errors.usage("This needs a type and number, for example structure/72.")
    return f"cidoc/{refs.COLLECTIONS[target.kind]}/{segment(target.token)}/"


def record_versions(ref: str, number: int = typer.Argument(0, help="One version number.")):
    """Published versions of a record."""
    base = f"cidoc/public/records/{segment(refs.parse(ref).public)}/versions/"
    emit("record.versions", Client().get(base + (f"{number}/" if number else "")))


def record_page(ref: str):
    """The sections of the record's public page, with its facts."""
    emit("record.page", Client().get(_typed(refs.parse(ref)) + "page/"))


def record_related(ref: str, depth: int = typer.Option(1, "--depth")):
    """What is connected to a record."""
    target = refs.parse(ref)
    client = Client()
    iri = f"{HG_NS}resource/{target.kind}/{target.token}"
    related = client.get("cidoc/related/", params={"domain": target.kind, "id": target.token})
    graph = client.get("cidoc/kg/neighborhood/", params={"uri": iri, "depth": depth})
    emit("record.related", {"records": related, "graph": graph})


def _write_target(kind_or_ref: str) -> str:
    return _typed(refs.parse(kind_or_ref))


def _collect(field_values: list[str], input: str, editor: bool, template: dict) -> dict:
    body = {**read_body(input), **parse_pairs(field_values, label="--field")}
    if editor:
        body = _edit_json({**template, **body})
    return body


def _edit_json(start: dict) -> dict:
    if not prompts.interactive():
        raise errors.usage("--editor needs a terminal; use --field or --input.")
    edited = typer.edit(json.dumps(start, indent=2, ensure_ascii=False), extension=".json", require_save=True)
    if edited is None:
        raise HgError("Nothing saved; cancelled.", code="cancelled")
    try:
        return {k: v for k, v in json.loads(edited).items() if v not in ("", None, [])}
    except ValueError as exc:
        raise errors.usage(f"Not valid JSON: {exc}") from exc


def registry(client: Client) -> dict:
    return client.get("cidoc/schema/registry/")


def class_schema(client: Client, kind: str) -> dict:
    found = registry(client).get("classes", {}).get(kind)
    if not found:
        raise HgError(f"The server has no schema for {kind!r}.", code="unknown_class", exit_code=errors.NOT_FOUND,
                      command="hg schema")  # fmt: skip
    return found


def schema(kind: str = typer.Argument("", help="Record type; omit to list them.")):
    """Fields, allowed values and an example for a record type."""
    client = Client()
    everything = registry(client)
    if not kind:
        rows = [{"key": k, "label": v.get("label"), "description": v.get("description")}
                for k, v in everything.get("classes", {}).items()]  # fmt: skip
        emit("schema.list", rows)
        return
    key = refs.kind_of(kind) if kind.replace("-", "_") in refs.COLLECTIONS else kind
    spec = everything.get("classes", {}).get(key) or class_schema(client, key)
    enums = everything.get("enums", {})
    fields = []
    for f in spec.get("fields", []):
        item = {k: f.get(k) for k in ("key", "label", "type", "required", "multivalued", "description")}
        values = enums.get(f.get("relationTo") or f.get("enum") or "")
        if values:
            item["values"] = values
        if f.get("relationTo"):
            item["refers_to"] = f["relationTo"]
        fields.append(item)
    example = {f["key"]: (f["values"][0] if isinstance(f.get("values"), list) and f["values"] else f"<{f['type']}>")
               for f in fields if f["required"]}  # fmt: skip
    emit("schema.class", {"key": key, "label": spec.get("label"), "fields": fields, "example": example},
         next_step=f"hg record create {key} --editor")  # fmt: skip


def record_create(
    kind: str,
    field: list[str] = typer.Option([], "--field", "-f", help="key=value, key:=json."),
    input: str = typer.Option("", "--input", help="JSON file, or -."),
    editor: bool = typer.Option(False, "--editor", "-e"),
    dry_run: bool = typer.Option(False, "--dry-run"),
):
    """Create a record. It goes to review before anyone else sees it."""
    key = refs.kind_of(kind)
    client = Client()
    template = {}
    if editor:
        spec = class_schema(client, key)
        template = {f["key"]: "" for f in spec.get("fields", [])}
    body = _collect(field, input, editor, template)
    if not body:
        if not prompts.interactive():
            raise errors.usage("No fields given.", command=f"hg schema {key}")
        for f in class_schema(client, key).get("fields", []):
            if f.get("required"):
                body[f["key"]] = prompts.ask(f.get("label") or f["key"], flag=f"--field {f['key']}=")
    perform(client, "POST", f"cidoc/{refs.COLLECTIONS[key]}/", body=body, dry_run=dry_run, kind="record.create",
            next_step="hg work list")  # fmt: skip


def record_edit(
    ref: str,
    field: list[str] = typer.Option([], "--field", "-f"),
    input: str = typer.Option("", "--input"),
    editor: bool = typer.Option(False, "--editor", "-e"),
    dry_run: bool = typer.Option(False, "--dry-run"),
):
    """Change a record. Published content stays live until review accepts the change."""
    path = _write_target(ref)
    client = Client()
    template = client.get(path) if editor else {}
    body = _collect(field, input, editor, template)
    if editor:
        body = {k: v for k, v in body.items() if template.get(k) != v}
    if not body:
        raise errors.usage("Nothing to change.")
    perform(client, "PATCH", path, body=body, dry_run=dry_run, kind="record.edit", next_step="hg work list")


def record_delete(ref: str, yes: bool = typer.Option(False, "--yes", "-y"),
                  dry_run: bool = typer.Option(False, "--dry-run")):  # fmt: skip
    """Delete a record you are allowed to delete."""
    path = _write_target(ref)
    if not dry_run:
        prompts.confirm(f"Delete {ref}?", yes=yes)
    perform(Client(), "DELETE", path, dry_run=dry_run, kind="record.delete")


def record_revert(
    ref: str,
    revision: int = typer.Option(..., "--revision"),
    yes: bool = typer.Option(False, "--yes", "-y"),
    dry_run: bool = typer.Option(False, "--dry-run"),
):
    """Return a record to an earlier revision (reviewers)."""
    target = refs.parse(ref)
    path = f"cidoc/{refs.COLLECTIONS[target.kind]}/{segment(target.token)}/revert/"
    if not dry_run:
        prompts.confirm(f"Revert {ref} to revision {revision}?", yes=yes)
    perform(Client(), "POST", path, body={"revision_number": revision}, dry_run=dry_run, kind="record.revert")


def record_download(
    ref: str,
    format: str = typer.Option("ttl", "--format", help="ttl, jsonld or json."),
    output: str = typer.Option("-", "--output", "-o"),
):
    """Export one record."""
    target = refs.parse(ref)
    client = Client()
    if format == "json":
        data = client.get(f"cidoc/public/records/{segment(target.public)}/")
        content = json.dumps(data, ensure_ascii=False, indent=2).encode()
    elif format in ("ttl", "jsonld"):
        accept = "text/turtle" if format == "ttl" else "application/ld+json"
        content = client.request("GET", f"lod/resource/{segment(target.kind)}/{segment(target.token)}",
                                 headers={"Accept": accept}, raw=True).content  # fmt: skip
    else:
        raise errors.usage("--format is ttl, jsonld or json.")
    if output == "-":
        typer.echo(content.decode("utf-8", "replace"))
    else:
        Path(output).write_bytes(content)
        note(f"Wrote {output}.")


def sparql(
    query: str = typer.Argument("", help="A read-only query."),
    file: str = typer.Option("", "--file", "-f"),
    csv_output: bool = typer.Option(False, "--csv"),
):
    """Query the public graph."""
    text = read_text(file) if file else query
    if not text.strip():
        raise errors.usage("Give a query, or --file.")
    client = Client()
    if csv_output:
        typer.echo(client.request("GET", "sparql/", params={"query": text},
                                  headers={"Accept": "text/csv"}, raw=True).text)  # fmt: skip
        return
    emit("sparql", _select(client, text))


def _select(client: Client, query: str):
    data = client.get("sparql/", params={"query": query}, headers={"Accept": "application/sparql-results+json"})
    if isinstance(data, str):
        data = json.loads(data)
    if isinstance(data, dict) and "results" in data and isinstance(data["results"], dict):
        return [{k: v.get("value") for k, v in row.items()} for row in data["results"].get("bindings", [])]
    return data


def connections(ref: str, depth: int = typer.Option(2, "--depth")):
    """What is one or two steps from a record."""
    target = refs.parse(ref)
    iri = f"{HG_NS}resource/{target.kind}/{target.token}"
    emit("connections", Client().get("cidoc/kg/neighborhood/", params={"uri": iri, "depth": depth}))


def ask(question: list[str]):
    """Ask the assistant; answers come from published records and name their sources."""
    client = Client()
    session = client.post("assistant/session/", json={})
    token = session.get("session") or session.get("token") or ""
    reply = client.post("assistant/chat/", json={"message": " ".join(question)},
                        headers={"X-HG-Chat-Session": token})  # fmt: skip

    def human(console):
        console.print(reply.get("message", ""), markup=False, soft_wrap=True)
        for source in reply.get("sources", []):
            console.print(f"  - {source.get('title', '')} {source.get('url', '')}", markup=False, soft_wrap=True)

    emit("ask", reply, human=human)


def media_download(
    media_id: str,
    output: str = typer.Option(..., "--output", "-o"),
    size: str = typer.Option("", "--size", help="w500, w960 or w1600."),
):
    """Download a photograph you may see."""
    path = f"data/gallery-media/{segment(media_id)}/" + (f"derivatives/{segment(size + '.jpg')}/" if size else "file/")
    perform(Client(), "GET", path, output=output)


def photo_add(
    ref: str,
    files: list[Path],
    licence: str = typer.Option(..., "--licence"),
    credit: str = typer.Option(..., "--credit"),
    consent: str = typer.Option(..., "--consent", help="Basis on which people shown agreed."),
    alt: str = typer.Option(..., "--alt", help="What the picture shows."),
    keep_location: bool = typer.Option(False, "--keep-location", help="Upload even if a photo holds GPS data."),
    dry_run: bool = typer.Option(False, "--dry-run"),
):
    """Propose photographs for a published record."""
    path = _write_target(ref) + "photos/"
    content = []
    for file in files:
        if not file.is_file():
            raise errors.usage(f"No file: {file}")
        data = file.read_bytes()
        # An exact location can give away a vulnerable object; EXIF marks GPS with tag 0x8825.
        head = data[:131072]
        if not keep_location and b"Exif" in head and (b"\x88\x25" in head or b"\x25\x88" in head):
            raise HgError(f"{file.name} may hold GPS location data.", code="photo_has_location",
                          exit_code=errors.CHECKS_FAILED,
                          hint="Remove the location from the file, or add --keep-location.")  # fmt: skip
        content.append(("file", (file.name, data)))
    client = Client()
    form = {"license": licence, "credit": credit, "consent_basis": consent, "alt_text": alt}
    if dry_run:
        emit("dry-run", {"method": "POST", "url": client.url(path), "files": [f.name for f in files], "fields": form})
        return
    emit("photo.add", client.request("POST", path, data=form, files=content), next_step="hg work list")


def _file(path: Path) -> tuple[str, bytes]:
    if not path.is_file():
        raise errors.usage(f"No file: {path}")
    return path.name, path.read_bytes()


def profile_image(file: Path, yes: bool = typer.Option(False, "--yes", "-y")):
    """Set your profile picture."""
    part = [("profile_image", _file(file))]
    prompts.confirm(f"Upload {file.name} as your public profile picture?", yes=yes)
    emit("profile.image", Client().post("data/user/profile-image/", files=part))


def project_asset_upload(
    project: str = typer.Argument(..., help="Project slug."),
    file: Path = typer.Argument(...),
    role: str = typer.Option("", "--role", help="How the file is used; evidence by default."),
    caption: str = typer.Option("", "--caption"),
    language: str = typer.Option("", "--language"),
    institution: str = typer.Option("", "--institution"),
    collection: str = typer.Option("", "--collection"),
    copyright_note: str = typer.Option("", "--copyright"),
):
    """Upload a file into a project."""
    fields = {
        "role": role, "caption": caption, "language": language, "source_institution": institution,
        "collection_name": collection, "copyright_note": copyright_note,
    }  # fmt: skip
    data = {k: v for k, v in fields.items() if v}
    path = f"data/projects/{segment(project)}/assets/upload/"
    emit("project.asset.upload", Client().post(path, data=data, files=[("file", _file(file))]))


COMMANDS = {
    "profile image": profile_image,
    "project asset upload": project_asset_upload,
    "search": search,
    "find": find,
    "schema": schema,
    "sparql": sparql,
    "connections": connections,
    "ask": ask,
    "record list": record_list,
    "record view": record_view,
    "record versions": record_versions,
    "record facts": record_page,
    "record related": record_related,
    "record create": record_create,
    "record edit": record_edit,
    "record delete": record_delete,
    "record revert": record_revert,
    "record download": record_download,
    "media download": media_download,
    "photo add": photo_add,
}

_TYPED = [*refs.COLLECTIONS.values(), "contribute/structures", "contribute/rituals", "contribute/deities",
          "contribute/guthis"]  # fmt: skip
COVERS = [
    "POST data/user/profile-image/", "POST data/projects/{}/assets/upload/",
    "POST search/match/", "GET search/", "GET cidoc/public/records/", "GET cidoc/public/records/{}/",
    "GET cidoc/public/records/{}/versions/", "GET cidoc/public/records/{}/versions/{}/",
    "GET cidoc/schema/registry/", "GET cidoc/sparql/", "GET cidoc/related/", "GET cidoc/kg/neighborhood/",
    "POST assistant/session/", "POST assistant/chat/", "POST cidoc/{}/{}/revert/",
    "GET data/gallery-media/{}/file/", "GET data/gallery-media/{}/derivatives/{}/",
]  # fmt: skip
for _c in _TYPED:
    # "contribute/..." repeats the typed collections for the web wizard.
    COVERS += [f"GET cidoc/{_c}/", f"POST cidoc/{_c}/", f"GET cidoc/{_c}/{{}}/", f"PATCH cidoc/{_c}/{{}}/",
               f"DELETE cidoc/{_c}/{{}}/", f"GET cidoc/{_c}/{{}}/page/", f"POST cidoc/{_c}/{{}}/photos/"]  # fmt: skip
