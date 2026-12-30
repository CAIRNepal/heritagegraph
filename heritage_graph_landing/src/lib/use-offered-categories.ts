"use client";

import { useEffect, useState } from "react";

import { offeredCategories, type HeritageCategory } from "@/lib/heritage-record";

let cache: Promise<HeritageCategory[]> | null = null;

function load(): Promise<HeritageCategory[]> {
  cache ??= fetch("/api/categories")
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
    .then((body: { categories: HeritageCategory[] }) => body.categories)
    .catch(() => {
      cache = null; // ask again next time
      return offeredCategories();
    });
  return cache;
}

/** The categories to list in the site's chrome: the original ones until the catalog answers. */
export function useOfferedCategories(): HeritageCategory[] {
  const [categories, setCategories] = useState<HeritageCategory[]>(() => offeredCategories());
  useEffect(() => {
    let live = true;
    load().then((c) => live && setCategories(c));
    return () => {
      live = false;
    };
  }, []);
  return categories;
}
