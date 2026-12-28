"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Search } from "lucide-react";

import { useT } from "@/lib/use-t";

export function SearchBox() {
  const router = useRouter();
  const t = useT("home");
  const [query, setQuery] = useState("");

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = query.trim();
    router.push(q ? `/explore?q=${encodeURIComponent(q)}` : "/explore");
  }

  return (
    <form
      role="search"
      onSubmit={onSubmit}
      className="flex items-center border border-outline bg-background focus-within:border-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foreground"
    >
      <Search className="ml-4 size-5 shrink-0 text-outline" aria-hidden />
      <input
        type="search"
        name="q"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("search.placeholder")}
        aria-label={t("search.label")}
        className="min-w-0 flex-1 bg-transparent px-3 py-3.5 outline-none placeholder:text-muted-foreground"
      />
      <button
        type="submit"
        className="label-caps m-1.5 bg-foreground px-5 py-2.5 text-background hover:bg-primary-container hover:text-primary-fill-foreground"
      >
        {t("search.submit")}
      </button>
    </form>
  );
}
