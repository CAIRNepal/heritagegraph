import type { SharePlatform } from "@/hooks/use-contributions";

/** The page a contribution is read on. Shared links must open this, not an API id. */
export function entitySharePath(entityId: string): string {
  return `/knowledge/entity/view/${encodeURIComponent(entityId)}`;
}

/** Where each platform's share window opens. Copying has no window. */
export function shareTarget(
  platform: Exclude<SharePlatform, "copy_link">,
  url: string,
  text: string,
  subject: string,
): string {
  const u = encodeURIComponent(url);
  switch (platform) {
    case "twitter":
      return `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${u}`;
    case "facebook":
      return `https://www.facebook.com/sharer/sharer.php?u=${u}`;
    case "linkedin":
      return `https://www.linkedin.com/sharing/share-offsite/?url=${u}`;
    case "email":
      return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`${text}\n${url}`)}`;
  }
}
