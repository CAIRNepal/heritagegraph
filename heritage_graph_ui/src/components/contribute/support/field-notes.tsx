"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";

import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatDay } from "@/lib/contribution-stage";

import { request, useLoad } from "./api";
import { AuthImage, Choices, control, Empty, Field, fileProblem, Loaded, PageShell, PhotoField, Section, useSubmit } from "./common";

interface Note {
  id: string;
  text: string;
  place_text: string;
  latitude: number | null;
  longitude: number | null;
  location_exact: boolean;
  owner: string;
  photo_id: string | null;
  entity_id: string | null;
  created_at: string;
}

const CATEGORIES = ["monument", "artifact", "ritual", "festival", "tradition", "document", "other"] as const;

type Sharing = "none" | "rough" | "exact";

function NoteForm({ onSaved }: { onSaved: () => void }) {
  const t = useTranslations("contributorSupport.fieldNote");
  const submit = useSubmit();
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [place, setPlace] = useState("");
  const [sharing, setSharing] = useState<Sharing>("none");
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationFailed, setLocationFailed] = useState(false);
  const [saved, setSaved] = useState(false);

  // The device is only asked once the contributor chooses to include a location.
  function choose(next: Sharing) {
    setSharing(next);
    setLocationFailed(false);
    if (next === "none" || coords) return;
    if (!navigator.geolocation) {
      setLocationFailed(true);
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setCoords({ latitude: p.coords.latitude, longitude: p.coords.longitude });
        setLocating(false);
      },
      () => {
        setLocationFailed(true);
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    if (!text.trim()) {
      submit.setErrors({ text: t("needText") });
      return;
    }
    if (file && fileProblem(file)) return;
    const form = new FormData();
    form.append("text", text.trim());
    form.append("place_text", place.trim());
    if (sharing !== "none" && coords) {
      form.append("latitude", String(coords.latitude));
      form.append("longitude", String(coords.longitude));
      form.append("location_exact", String(sharing === "exact"));
    }
    if (file) form.append("file", file, file.name);
    const ok = await submit.run(async (token) => {
      await request(token, "field-notes/", "POST", form);
    });
    if (!ok) return;
    setFile(null);
    setText("");
    setPlace("");
    setSharing("none");
    setCoords(null);
    setSaved(true);
    onSaved();
  }

  return (
    <form onSubmit={save} noValidate className="space-y-4">
      <PhotoField file={file} onChange={setFile} />
      <Field label={t("sentence")} error={submit.errors.text}>
        {(id) => <Textarea id={id} rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
      <Field label={t("place")}>{(id) => <Input id={id} className="min-h-11" maxLength={200} value={place} onChange={(e) => setPlace(e.target.value)} />}</Field>
      <Choices
        legend={t("location")}
        value={sharing}
        onChange={choose}
        options={(["none", "rough", "exact"] as const).map((v) => ({ value: v, label: t(`sharing.${v}`), hint: t(`sharingHint.${v}`) }))}
      />
      <p role="status" className="text-sm text-muted-foreground">
        {locating ? t("locating") : locationFailed ? t("locationFailed") : sharing !== "none" && coords ? t("located") : ""}
      </p>
      {submit.feedback}
      {saved ? (
        <p role="status" className="border border-primary bg-primary/10 p-3 text-sm">
          {t("saved")}
        </p>
      ) : null}
      <Button type="submit" className="min-h-11 w-full" disabled={submit.sending || locating}>
        {submit.sending ? t("saving") : t("save")}
      </Button>
    </form>
  );
}

function NoteCard({ note, onChange }: { note: Note; onChange: () => void }) {
  const t = useTranslations("contributorSupport.fieldNote");
  const locale = useLocale();
  const submit = useSubmit();
  const [converting, setConverting] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<string>("monument");
  const [includeLocation, setIncludeLocation] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <li className="border border-border">
      <div className="flex gap-3 p-3">
        {note.photo_id ? <AuthImage path={`photos/${note.photo_id}/`} alt="" className="size-20 shrink-0 object-cover" /> : <span className="flex size-20 shrink-0 items-center justify-center bg-muted"><HgIcon name="place" size={24} /></span>}
        <div className="min-w-0 space-y-1">
          <p className="break-words text-sm">{note.text}</p>
          <p className="text-xs text-muted-foreground">
            {[
              formatDay(locale, note.created_at),
              note.place_text,
              note.latitude === null ? "" : note.location_exact ? t("hasExact") : t("hasRough"),
              note.owner,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      </div>
      <div className="space-y-3 border-t border-border p-3">
        {note.entity_id ? (
          <Button asChild variant="outline" className="min-h-11">
            <Link href={`/contribute/consent/${note.entity_id}`}>{t("openRecord")}</Link>
          </Button>
        ) : converting ? (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (name.trim().length < 2) {
                submit.setErrors({ name: t("needName") });
                return;
              }
              await submit.run(async (token) => {
                await request(token, `field-notes/${note.id}/`, "POST", { name: name.trim(), category, include_location: includeLocation });
                onChange();
              });
            }}
          >
            <Field label={t("recordName")} error={submit.errors.name}>
              {(id) => <Input id={id} className="min-h-11" maxLength={255} value={name} onChange={(e) => setName(e.target.value)} />}
            </Field>
            <Field label={t("category")} error={submit.errors.category}>
              {(id) => (
                <select id={id} className={control} value={category} onChange={(e) => setCategory(e.target.value)}>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {t(`categories.${c}`)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            {note.latitude !== null ? (
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" className="size-5 accent-primary" checked={includeLocation} onChange={(e) => setIncludeLocation(e.target.checked)} />
                {t("includeLocation")}
              </label>
            ) : null}
            <p className="text-xs text-muted-foreground">{t("convertHint")}</p>
            {submit.feedback}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" className="min-h-11" disabled={submit.sending}>
                {t("send")}
              </Button>
              <Button type="button" variant="outline" className="min-h-11" onClick={() => setConverting(false)}>
                {t("cancel")}
              </Button>
            </div>
          </form>
        ) : (
          <>
            {submit.feedback}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="min-h-11" onClick={() => setConverting(true)}>
                {t("convert")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 text-destructive"
                onClick={() => {
                  if (!confirmDelete) return setConfirmDelete(true);
                  void submit.run(async (token) => {
                    await request(token, `field-notes/${note.id}/`, "DELETE");
                    onChange();
                  });
                }}
              >
                {confirmDelete ? t("confirmDelete") : t("delete")}
              </Button>
            </div>
          </>
        )}
      </div>
    </li>
  );
}

/** Other people's notes that are not records yet; only reviewers get these. */
function OpenNotes() {
  const t = useTranslations("contributorSupport.fieldNote");
  const state = useLoad<{ results: Note[] }>("field-notes/?all=1");
  return (
    <Section icon="community" title={t("open")} hint={t("openHint")}>
      <Loaded state={state} onRetry={state.reload}>
        {(data) =>
          data.results.length === 0 ? (
            <Empty icon="place">{t("openNone")}</Empty>
          ) : (
            <ul className="space-y-3">
              {data.results.map((n) => (
                <NoteCard key={n.id} note={n} onChange={state.reload} />
              ))}
            </ul>
          )
        }
      </Loaded>
    </Section>
  );
}

export function FieldNotes() {
  const t = useTranslations("contributorSupport.fieldNote");
  const state = useLoad<{ results: Note[]; can_review: boolean }>("field-notes/");
  return (
    <PageShell icon="place" title={t("title")} intro={t("intro")}>
      <Section icon="contribute" title={t("new")}>
        <NoteForm onSaved={state.reload} />
      </Section>
      <Section icon="history" title={t("mine")} hint={t("private")}>
        <Loaded state={state} onRetry={state.reload}>
          {(data) =>
            data.results.length === 0 ? (
              <Empty icon="place">{t("none")}</Empty>
            ) : (
              <ul className="space-y-3">
                {data.results.map((n) => (
                  <NoteCard key={n.id} note={n} onChange={state.reload} />
                ))}
              </ul>
            )
          }
        </Loaded>
      </Section>
      {state.data?.can_review ? <OpenNotes /> : null}
    </PageShell>
  );
}
