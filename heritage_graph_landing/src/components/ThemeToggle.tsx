"use client";

import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";

import { useT } from "@/lib/use-t";

export function ThemeToggle() {
  const t = useT("chrome");
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <button
      type="button"
      aria-label={resolvedTheme === "dark" ? t("theme.toLight") : resolvedTheme === "light" ? t("theme.toDark") : t("theme.toggle")}
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
      className="inline-flex h-11 w-11 items-center justify-center border text-foreground hover:border-foreground"
    >
      <Sun className="hidden h-4 w-4 dark:block" />
      <Moon className="h-4 w-4 dark:hidden" />
    </button>
  );
}
