"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { EntitySearch } from "@/components/contribute/entity-search";
import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { apiFetchJson } from "@/lib/api-client";
import { getPublicApiUrl } from "@/lib/api-base";
import { useOntology } from "@/lib/ontology/OntologyProvider";
import { cn } from "@/lib/utils";

import { Empty, ListSkeleton, LoadError, authed, tap, useAuthedData } from "./common";

interface PublicRecord {
  name: string;
  media: { url: string; medium_url: string; artist?: string; license?: string }[];
}

/** Lines the phone's camera up with an existing photograph of a record. */
export function ThenAndNow() {
  const t = useTranslations("contributeAids.thenNow");
  const initial = useSearchParams().get("record");
  const { getOntologyClass } = useOntology();
  const [ref, setRef] = useState(initial && /^(hg-[a-z]+-\d+|Q\d+)$/.test(initial) ? initial : null);
  const [picked, setPicked] = useState<{ id: string | number; name: string } | null>(null);
  const [opacity, setOpacity] = useState(50);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [camera, setCamera] = useState<"off" | "asking" | "denied" | "failed">("off");
  const [shot, setShot] = useState<{ url: string; blob: Blob } | null>(null);
  const [old, setOld] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);

  const load = useCallback(
    (token: string) =>
      apiFetchJson<PublicRecord>(`${getPublicApiUrl().replace(/\/$/, "")}/api/v1/cidoc/public/records/${ref}/`, authed(token)),
    [ref],
  );
  const { data, error, loading, retry } = useAuthedData(ref ? load : null);
  const photo = data?.media[0];

  // Uploaded photos are served by the API host, which the page may only fetch.
  useEffect(() => {
    setOld(null);
    if (!photo) return;
    const url = photo.medium_url || photo.url;
    if (/^https:/.test(url)) return setOld(url);
    let object = "";
    let live = true;
    fetch(`${getPublicApiUrl().replace(/\/$/, "")}${url}`)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((blob) => {
        if (!live) return;
        object = URL.createObjectURL(blob);
        setOld(object);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      if (object) URL.revokeObjectURL(object);
    };
  }, [photo]);

  useEffect(() => {
    if (video.current) video.current.srcObject = stream;
    return () => stream?.getTracks().forEach((track) => track.stop());
  }, [stream]);

  useEffect(() => () => void (shot && URL.revokeObjectURL(shot.url)), [shot]);

  const openCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) return setCamera("failed");
    setCamera("asking");
    try {
      setStream(await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }));
      setShot(null);
      setCamera("off");
    } catch (e) {
      setCamera(e instanceof DOMException && e.name === "NotAllowedError" ? "denied" : "failed");
    }
  };

  const take = () => {
    const v = video.current;
    if (!v?.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")?.drawImage(v, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      setShot({ blob, url: URL.createObjectURL(blob) });
      setStream(null);
    }, "image/jpeg", 0.9);
  };

  const endpoint = getOntologyClass("structure")?.apiEndpoint ?? "/cidoc/structures/";

  return (
    <div className="space-y-4">
      <div className="space-y-1 border border-border bg-card p-4">
        <p className="text-sm font-medium">{t("choose")}</p>
        <EntitySearch label="" endpoint={endpoint} value={picked}
          onSelect={(s) => {
            setPicked(s ? { id: s.id, name: s.name } : null);
            setRef(s ? `hg-structure-${s.id}` : null);
            setStream(null);
            setShot(null);
          }}
          placeholder={t("choosePlaceholder")} />
        <Link href="/contribute/nearby" className={cn(tap, "inline-flex items-center text-sm underline underline-offset-4")}>
          {t("fromNearby")}
        </Link>
      </div>

      {ref && loading ? <ListSkeleton rows={2} /> : null}
      {error ? <LoadError error={error} onRetry={retry} /> : null}
      {data && !photo ? <Empty title={t("noPhoto")} description={t("noPhotoHint")} /> : null}
      {data && photo ? (
        <div className="space-y-3">
          <h2 className="font-serif text-xl font-semibold">{data.name}</h2>
          <div className="relative w-full overflow-hidden border border-border bg-muted">
            {stream ? (
              <>
                <video ref={video} autoPlay muted playsInline className="block w-full" />
                {old ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={old} alt="" aria-hidden className="pointer-events-none absolute inset-0 size-full object-contain"
                    style={{ opacity: opacity / 100 }} />
                ) : null}
              </>
            ) : old ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={old} alt={t("oldAlt", { name: data.name })} className="block w-full" />
            ) : (
              <p className="p-6 text-sm">{t("photoLoading")}</p>
            )}
          </div>
          {photo.artist || photo.license ? (
            <p className="break-words text-xs text-muted-foreground">
              {t("credit", { credit: [photo.artist, photo.license].filter(Boolean).join(", ") })}
            </p>
          ) : null}
          {stream ? (
            <label className={cn(tap, "flex items-center gap-3 text-sm")}>
              {t("overlay")}
              <input type="range" min={0} max={100} value={opacity} className="h-11 flex-1 accent-primary"
                onChange={(e) => setOpacity(Number(e.target.value))} />
            </label>
          ) : null}
          {camera === "denied" || camera === "failed" ? (
            <p className="border border-warning/40 bg-warning/5 p-3 text-sm" role="alert">{t(camera)}</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {stream ? (
              <>
                <Button type="button" className={tap} onClick={take}>{t("take")}</Button>
                <Button type="button" variant="outline" className={tap} onClick={() => setStream(null)}>{t("close")}</Button>
              </>
            ) : (
              <Button type="button" className={cn(tap, "gap-2")} disabled={camera === "asking"} onClick={() => void openCamera()}>
                <HgIcon name="upload" className="size-4" />
                {shot ? t("retake") : t("open")}
              </Button>
            )}
          </div>
          {shot ? (
            <div className="space-y-2 border border-border bg-card p-4">
              <p className="text-sm font-medium">{t("yours")}</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={shot.url} alt={t("yours")} className="block w-full" />
              <p className="text-sm text-muted-foreground">{t("saveThenSend")}</p>
              <div className="flex flex-wrap gap-2">
                <Button asChild className={tap}>
                  <a href={shot.url} download={`${ref}-today.jpg`}>{t("save")}</a>
                </Button>
                <Button asChild variant="outline" className={tap}>
                  <Link href={`/contribute/photos?record=${ref}`}>{t("send")}</Link>
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
