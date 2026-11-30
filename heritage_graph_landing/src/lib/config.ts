function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

export const API_URL = trimSlash(
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000",
);
export const APP_URL = trimSlash(
  process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
);

export interface Category {
  slug: string;
  label: string;
}

export const CATEGORIES: Category[] = [
  { slug: "monuments", label: "Monuments" },
  { slug: "festivals", label: "Festivals" },
  { slug: "deities", label: "Deities" },
  { slug: "persons", label: "People" },
  { slug: "guthis", label: "Guthis" },
  { slug: "rituals", label: "Rituals" },
];

export function exploreHref(category?: string): string {
  return category ? `/explore?category=${encodeURIComponent(category)}` : "/explore";
}
