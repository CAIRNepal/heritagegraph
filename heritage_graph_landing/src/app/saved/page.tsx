import type { Metadata } from "next";
import { SavedList } from "@/components/SavedList";
import { T } from "@/components/T";

export const metadata: Metadata = {
  title: "My Collection | HeritageGraph",
  robots: { index: false },
};

export default function SavedPage() {
  return (
    <section className="mx-auto max-w-7xl px-5 py-12 md:px-8 md:py-16">
      <h1 className="text-display"><T k="chrome.saved.title" /></h1>
      <p className="mt-4 max-w-[65ch] text-muted-foreground">
        <T k="chrome.saved.intro" />
      </p>
      <div className="mt-8">
        <SavedList />
      </div>
    </section>
  );
}
