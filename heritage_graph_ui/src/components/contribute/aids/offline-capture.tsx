"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";

import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createDataSource } from "@/lib/data-source-api";
import { cn } from "@/lib/utils";

import { Empty, ListSkeleton, tap, useToken } from "./common";
import { indexedDbStore, itemsFor, sendItem, type OfflineItem } from "./offline-queue";

function subscribe(change: () => void) {
  window.addEventListener("online", change);
  window.addEventListener("offline", change);
  return () => {
    window.removeEventListener("online", change);
    window.removeEventListener("offline", change);
  };
}

export function OfflineCapture() {
  const t = useTranslations("contributeAids.offline");
  const { data: session } = useSession();
  const token = useToken();
  const signedInAs = session?.user?.email ?? "";
  // Kept so that a session check failing without signal does not orphan a note.
  const [owner, setOwner] = useState("");
  useEffect(() => {
    if (signedInAs) setOwner(signedInAs);
  }, [signedInAs]);

  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  const [list, setList] = useState<{ mine: OfflineItem[]; others: number } | null>(null);
  const [broken, setBroken] = useState(false);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [inputKey, setInputKey] = useState(0);
  const [sending, setSending] = useState<string | null>(null);
  const [sent, setSent] = useState<string[]>([]);

  const refresh = useCallback(async () => {
    if (!owner) return;
    try {
      setList(await itemsFor(indexedDbStore, owner));
    } catch {
      setBroken(true);
    }
  }, [owner]);
  useEffect(() => void refresh(), [refresh]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!owner) return;
    try {
      await indexedDbStore.put({
        id: crypto.randomUUID(),
        owner,
        title: title.trim(),
        note: note.trim(),
        photo,
        photoName: photo?.name ?? "",
        createdAt: Date.now(),
      });
    } catch {
      setBroken(true);
      return;
    }
    setTitle("");
    setNote("");
    setPhoto(null);
    setInputKey((k) => k + 1);
    await refresh();
  };

  const send = async (item: OfflineItem) => {
    if (!token) return;
    setSending(item.id);
    const ok = await sendItem(indexedDbStore, signedInAs, item, async (i) => {
      const file = i.photo ? new File([i.photo], i.photoName || "photo.jpg", { type: i.photo.type }) : undefined;
      await createDataSource(
        token,
        {
          name: i.title,
          source_type: file ? "image" : "field_survey",
          note: `${i.note}\n\n${t("captured", { date: new Date(i.createdAt).toISOString() })}`.trim(),
          // Field notes stay with their writer and curators until reviewed.
          access_tier: "org_only",
        },
        file,
      );
    });
    if (ok) setSent((s) => [...s, item.title]);
    setSending(null);
    await refresh();
  };

  if (broken) return <Empty title={t("noStorage")} />;

  return (
    <div className="space-y-4">
      <p className={cn("flex items-center gap-3 border p-3 text-sm", online ? "border-success/40 bg-success/10" : "border-warning/40 bg-warning/10")} role="status">
        <span className={cn("size-3", online ? "bg-success" : "bg-warning")} aria-hidden />
        {online ? t("online") : t("offline")}
      </p>
      <form onSubmit={(e) => void save(e)} className="space-y-3 border border-border bg-card p-4">
        <div className="space-y-1">
          <Label htmlFor="off-title">{t("name")}</Label>
          <Input id="off-title" required maxLength={300} value={title} className={cn(tap, "text-base sm:text-sm")}
            onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="off-note">{t("note")}</Label>
          <Textarea id="off-note" rows={4} value={note} className="text-base sm:text-sm" onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="off-photo">{t("photo")}</Label>
          <Input key={inputKey} id="off-photo" type="file" accept="image/*" className={cn(tap, "py-2")}
            onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
        </div>
        <Button type="submit" className={cn(tap, "gap-2")} disabled={!owner || !title.trim()}>
          <HgIcon name="download" className="size-4" />
          {t("keep")}
        </Button>
        <p className="text-xs leading-relaxed text-muted-foreground">{t("device")}</p>
      </form>

      <div aria-live="polite">
        {sent.map((name, i) => (
          <p key={i} className="mb-2 border border-success/40 bg-success/10 p-3 text-sm">{t("received", { name })}</p>
        ))}
      </div>
      <h2 className="font-serif text-xl font-semibold">{t("waiting")}</h2>
      {!list ? <ListSkeleton rows={2} /> : null}
      {list && list.mine.length === 0 ? <Empty title={t("empty")} /> : null}
      {list && list.mine.length > 0 ? (
        <ul className="divide-y divide-border border border-border bg-card">
          {list.mine.map((item) => (
            <li key={item.id} className="space-y-2 p-4">
              <div className="flex items-start gap-3">
                <HgIcon name={item.photo ? "upload" : "manuscript"} className="mt-1 size-5 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="break-words font-medium">{item.title}</p>
                  <p className="line-clamp-3 break-words text-sm text-muted-foreground">{item.note}</p>
                  <p className="text-sm">{t("notSent")}</p>
                  {item.error ? <p className="text-sm text-destructive" role="alert">{t("failed", { error: item.error })}</p> : null}
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="button" className={tap} disabled={!online || !token || !signedInAs || sending !== null}
                  onClick={() => void send(item)}>
                  {sending === item.id ? t("sending") : t("send")}
                </Button>
                <Button type="button" variant="outline" className={tap} disabled={sending !== null}
                  onClick={() => {
                    if (window.confirm(t("confirmDelete"))) void indexedDbStore.remove(item.id).then(refresh);
                  }}>
                  {t("delete")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {list && list.others > 0 ? <p className="text-sm text-muted-foreground">{t("others", { count: list.others })}</p> : null}
    </div>
  );
}
