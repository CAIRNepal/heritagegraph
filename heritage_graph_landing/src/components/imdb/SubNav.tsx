"use client";

import { useEffect, useState } from "react";

import type { Anchor } from "@/lib/page-layout";
import { pickActiveSection } from "@/lib/scroll-spy";
import { cn } from "@/lib/utils";

interface SubNavProps {
  anchors: Anchor[];
}

/** Sticky anchor sub-navigation; highlights the section currently in view. */
export function SubNav({ anchors }: SubNavProps) {
  const [active, setActive] = useState<string | undefined>(anchors[0]?.id);

  useEffect(() => {
    const ids = anchors.map((a) => a.id);
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(e.target.id);
          else visible.delete(e.target.id);
        }
        setActive(pickActiveSection(ids, visible));
      },
      { rootMargin: "-80px 0px -60% 0px" },
    );
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [anchors]);

  return (
    <nav aria-label="On this page" className="sticky top-0 z-10 border-b bg-background">
      <ul className="mx-auto flex max-w-7xl gap-6 overflow-x-auto px-5 py-3 text-sm md:px-8">
        {anchors.map((a) => (
          <li key={a.id}>
            <a
              href={`#${a.id}`}
              aria-current={active === a.id ? "location" : undefined}
              className={cn(
                "border-b-2 border-transparent pb-1 hover:text-accent",
                active === a.id && "border-accent font-semibold text-accent",
              )}
            >
              {a.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
