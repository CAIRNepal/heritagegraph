"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

interface PosterImageProps {
  src: string;
  alt: string;
  eager?: boolean;
  fit: "cover" | "contain";
  /** Rendered when the file fails to load (removed from Commons, rate-limited, offline). */
  fallback: React.ReactNode;
}

/** The image itself, as a client island so a failed load can fall back instead of showing a broken tile. */
export function PosterImage({ src, alt, eager, fit, fallback }: PosterImageProps) {
  const [failedSrc, setFailedSrc] = useState<string>();
  if (failedSrc === src) return <>{fallback}</>;
  return (
    // Wikimedia serves pre-sized thumbnails, so the Next image optimiser would only add a hop.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src)}
      className={cn("absolute inset-0 size-full", fit === "contain" ? "object-contain" : "object-cover")}
    />
  );
}
