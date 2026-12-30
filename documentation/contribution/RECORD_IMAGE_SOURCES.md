# Where record images come from

Record images are matched on an identifier the record already carries, never on its name or
position. This page says how, what is kept about each image, and how to repeat the runs.

| Records | Identifier | Image source | Published |
|---|---|---|---|
| Türkiye, imported from Wikidata | Wikidata Q-ID | Main image (`P18`) of the item, on Wikimedia Commons | 7,210 of 31,404 |
| Nepal, imported from DANAM | DANAM code (`hg:danamCode`) | heidICON, Nepal Heritage Documentation Project | 1,505 of 1,652 |

Counts are for the runs of 2026-12-28. Only a record with no image is filled.

## Türkiye: Wikidata

A record qualifies if the Q-ID in its source IRI and the one in its citation are the same.
Licence and author are read from the file's Commons page. Left out: 24,178 records whose
item has no image, 13 files that must be credited but name no author, 2 that are not
photographs and 1 missing file. Six videos and one audio file were found; they are listed as
`found, not published`, because `media` holds images only.

## Nepal: heidICON

heidICON puts the DANAM code in every file name: `LAL2400_P_20201106_04` is a photograph of
`LAL2400`. Kept are photographs of the monument itself, marked CC0 1.0 or CC BY-SA 4.0 on the
file, that name a rights holder. A plain view of the whole monument is preferred, then the
newest.

- Check of the match: the archive's own title agreed with the record name for 1,420 of the
  1,426 chosen photographs that have a caption. Three of the other six held a licence notice
  instead of a title; three are held for a curator.
- 88 chosen files had no caption. They were looked at one by one before publishing.
- Nine photographs are held for a curator.
- `data/heidicon/monuments-without-image.csv` lists the 147 monuments still without an image,
  with the reason for each.

## What is recorded

- `data/wikidata/record-media-sources.csv`: one row per file for both sources, with the
  record, identifier, file, caption, URL, source page, author, licence and retrieval date.
- `data/wikidata/record-images-snapshot.json` and `data/heidicon/record-images-snapshot.json`:
  the frozen inputs of the imports.
- On each record: the credit in `media`, and the statement it rests on in
  `field_sources.media`. Both are returned by `/api/v1/cidoc/public/records/<ref>/`.

Images keep their own licences. They are not covered by the licence of the dataset.

## Repeat it

```bash
python tools/fetch_wikidata_images.py QIDS.txt WIKIDATA.json
python tools/fetch_heidicon_images.py CODES.json HEIDICON.json
cd heritage_graph
python manage.py apply_wikidata_images --snapshot WIKIDATA.json   # dry run
python manage.py apply_record_images --snapshot HEIDICON.json     # dry run
```

Add `--apply` to write. Both archives serve anonymous clients slowly on purpose; an
interrupted fetch resumes.
