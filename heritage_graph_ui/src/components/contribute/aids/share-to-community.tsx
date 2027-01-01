"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { shareTarget } from "@/lib/share-links";
import { cn } from "@/lib/utils";

import { tap } from "./common";

/** The phone's share sheet where there is one, plain share links where not. */
export function ShareToCommunity({ path, title }: { path: string; title: string }) {
  const t = useTranslations("contributeAids.share");
  const [links, setLinks] = useState<string | null>(null);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);

  const share = async () => {
    const url = new URL(path, window.location.origin).toString();
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text: t("text", { title }), url });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
      }
    }
    setCopied(null);
    setLinks(links ? null : url);
  };

  const text = t("text", { title });
  const link = cn(tap, "inline-flex items-center border border-border px-4 text-sm hover:bg-muted");

  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" className={cn(tap, "gap-2")} onClick={() => void share()}>
        <HgIcon name="community" className="size-4" />
        {t("open")}
      </Button>
      {links ? (
        <div className="flex flex-wrap gap-2">
          <a className={link} target="_blank" rel="noopener noreferrer"
            href={`https://wa.me/?text=${encodeURIComponent(`${text} ${links}`)}`}>WhatsApp</a>
          <a className={link} target="_blank" rel="noopener noreferrer" href={shareTarget("facebook", links, text, title)}>Facebook</a>
          <a className={link} href={shareTarget("email", links, text, title)}>{t("email")}</a>
          <button type="button" className={link}
            onClick={() => navigator.clipboard.writeText(links).then(() => setCopied("yes"), () => setCopied("no"))}>
            {copied === "yes" ? t("copied") : t("copy")}
          </button>
          {copied === "no" ? <p role="alert" className="w-full break-all text-sm">{links}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
