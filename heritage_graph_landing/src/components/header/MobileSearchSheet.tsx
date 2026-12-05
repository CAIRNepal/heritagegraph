"use client";

import { X } from "lucide-react";

import { SearchCombobox } from "@/components/landing/SearchCombobox";

interface MobileSearchSheetProps {
  onClose: () => void;
}

/** Full-width search sheet for small screens. Esc or backdrop closes it. */
export function MobileSearchSheet({ onClose }: MobileSearchSheetProps) {
  return (
    <div
      className="fixed inset-0 z-50 bg-scrim/50"
      onClick={onClose}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        onClick={(e) => e.stopPropagation()}
        className="flex items-center gap-2 border-b bg-background p-3"
      >
        <SearchCombobox autoFocus onNavigate={onClose} />
        <button
          type="button"
          aria-label="Close search"
          onClick={onClose}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center border hover:border-foreground"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}
