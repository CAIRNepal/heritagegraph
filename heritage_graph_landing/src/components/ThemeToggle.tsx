"use client";

import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";

import { useT } from "@/lib/use-t";

export function ThemeToggle() {
  const t = useT("chrome");
  const { resolvedTheme, setTheme } = useTheme();
  // The server does not know the theme; say which one only once mounted, so the
  // first render matches what the server sent.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const theme = mounted ? resolvedTheme : undefined;
  return (
    <button
      type="button"
      aria-label={theme === "dark" ? t("theme.toLight") : theme === "light" ? t("theme.toDark") : t("theme.toggle")}
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
      className="inline-flex h-11 w-11 items-center justify-center border text-foreground hover:border-foreground"
    >
      <Sun className="hidden h-4 w-4 dark:block" />
      <Moon className="h-4 w-4 dark:hidden" />
    </button>
  );
}
