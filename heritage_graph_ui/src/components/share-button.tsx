"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Share2, Twitter, Facebook, Linkedin, Mail, Link2, Check } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSharing, type SharePlatform } from "@/hooks/use-contributions";
import { entitySharePath, shareTarget } from "@/lib/share-links";
import { cn } from "@/lib/utils";

interface ShareButtonProps {
  entityId: string;
  entityName: string;
  /** Page to share when it is not the contribution page for `entityId`. */
  path?: string;
  /** Not published yet: say that most people cannot open the link. */
  unpublished?: boolean;
  className?: string;
  variant?: "default" | "ghost" | "outline";
  size?: "sm" | "default" | "icon";
}

const PLATFORMS = [
  { key: "email", icon: Mail },
  { key: "facebook", icon: Facebook },
  { key: "linkedin", icon: Linkedin },
  { key: "twitter", icon: Twitter },
] as const;

export function ShareButton({
  entityId,
  entityName,
  path,
  unpublished = false,
  className,
  variant = "outline",
  size = "sm",
}: ShareButtonProps) {
  const t = useTranslations("recordActions.share");
  const { trackShare } = useSharing();
  const [copied, setCopied] = useState(false);

  const shareUrl = () => `${window.location.origin}${path ?? entitySharePath(entityId)}`;

  const handleCopy = async () => {
    const url = shareUrl();
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // No clipboard access: show the link so it can be copied by hand.
      toast.error(t("copyFailed"), { description: url });
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    toast.success(t("copied"));
    void trackShare(entityId, "copy_link");
  };

  const handleShare = (platform: Exclude<SharePlatform, "copy_link">) => {
    const target = shareTarget(
      platform,
      shareUrl(),
      t("text", { name: entityName }),
      t("subject", { name: entityName }),
    );
    if (platform === "email") window.location.href = target;
    else window.open(target, "_blank", "noopener,noreferrer");
    void trackShare(entityId, platform);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={variant}
          size={size}
          className={cn("gap-1.5", className)}
          aria-label={size === "icon" ? t("button") : undefined}
        >
          <Share2 className="h-3.5 w-3.5" aria-hidden />
          {size !== "icon" && t("button")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {unpublished ? (
          <>
            <DropdownMenuLabel className="text-xs font-normal leading-relaxed text-muted-foreground">
              {t("unpublished")}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuItem onClick={() => void handleCopy()}>
          {copied ? (
            <Check className="mr-2 h-4 w-4 text-success" aria-hidden />
          ) : (
            <Link2 className="mr-2 h-4 w-4" aria-hidden />
          )}
          {copied ? t("copied") : t("copy")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {PLATFORMS.map(({ key, icon: Icon }) => (
          <DropdownMenuItem key={key} onClick={() => handleShare(key)}>
            <Icon className="mr-2 h-4 w-4" aria-hidden />
            {t(key)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
