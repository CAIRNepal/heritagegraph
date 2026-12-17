"use client";

import { useTranslations } from "next-intl";
import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";

import { HgIcon } from "@/components/hg-icon";
import { getPublicApiUrl } from "@/lib/api-base";
import { proposedPhotosOf, type ProposedPhoto } from "@/lib/record-photos";

/**
 * A pending photo is not public, so an <img src> without credentials would 404.
 * The reviewer's token fetches it; the bytes are shown from a local object URL.
 */
function useAuthorizedImage(path: string): { url?: string; failed: boolean } {
  const { data: session } = useSession();
  const [state, setState] = useState<{ url?: string; failed: boolean }>({ failed: false });
  const token = session?.accessToken;
  useEffect(() => {
    let url: string | undefined;
    let alive = true;
    const base = getPublicApiUrl().replace(/\/$/, "");
    fetch(`${base}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : undefined })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(String(res.status)))))
      .then((blob) => {
        url = URL.createObjectURL(blob);
        if (alive) setState({ url, failed: false });
      })
      .catch(() => alive && setState({ failed: true }));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, token]);
  return state;
}

function PhotoCard({ photo }: { photo: ProposedPhoto }) {
  const t = useTranslations("reviewPhotos");
  const image = useAuthorizedImage(photo.rendition_path);
  const rows: [string, string][] = [
    [t("credit"), photo.credit],
    [t("license"), photo.license_label || photo.license],
    [t("consent"), t(`consentOptions.${photo.consent_basis}`)],
    [t("alt"), photo.alt_text],
    [t("caption"), photo.caption || "—"],
    [t("access"), photo.access_tier],
    [t("size"), photo.width && photo.height ? `${photo.width} × ${photo.height}` : "—"],
    [t("checksum"), photo.sha256.slice(0, 16)],
  ];
  return (
    <li className="grid gap-3 border p-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
      <div className="flex aspect-[4/3] items-center justify-center bg-muted">
        {image.url ? (
          // eslint-disable-next-line @next/next/no-img-element -- a local blob of a private file
          <img src={image.url} alt={photo.alt_text} className="size-full object-contain" />
        ) : (
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <HgIcon name="upload" size={16} />
            {image.failed ? t("unavailable") : t("loading")}
          </span>
        )}
      </div>
      <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

/** Shown on the review page when the change under review adds photographs to a published record. */
export function ProposedPhotos({ revisionData }: { revisionData: Record<string, unknown> }) {
  const t = useTranslations("reviewPhotos");
  const photos = proposedPhotosOf(revisionData);
  if (photos.length === 0) return null;
  return (
    <section aria-labelledby="proposed-photos" className="space-y-3">
      <div>
        <h4 id="proposed-photos" className="font-semibold">
          {t("title", { count: photos.length })}
        </h4>
        <p className="text-xs text-muted-foreground">{t("checklist")}</p>
      </div>
      <ul className="space-y-3">
        {photos.map((p) => (
          <PhotoCard key={p.media_id} photo={p} />
        ))}
      </ul>
    </section>
  );
}
