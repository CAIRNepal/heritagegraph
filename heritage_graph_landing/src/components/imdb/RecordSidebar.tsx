import Link from "next/link";
import { SIDEBAR_DUMMY } from "@/data/sidebar-dummy";
import { APP_URL } from "@/lib/config";
import type { HeritageRecord } from "@/lib/heritage-record";
import { selectSidebar, type SidebarCollection } from "@/lib/sidebar-content";

interface SidebarBlockProps {
  id: string;
  title: string;
  placeholder?: boolean;
  children: React.ReactNode;
}

function SidebarBlock({ id, title, placeholder, children }: SidebarBlockProps) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div className="flex items-baseline gap-2 border-l-4 border-accent pl-3">
        <h2 id={id} className="text-xl">
          {title}
        </h2>
        {placeholder && <span className="label-caps text-outline">Placeholder</span>}
      </div>
      {children}
    </section>
  );
}

interface CollectionListProps {
  collections: SidebarCollection[];
}

function CollectionList({ collections }: CollectionListProps) {
  return (
    <ul className="divide-y border bg-surface-low">
      {collections.map((c) => (
        <li key={c.id} className="p-3">
          <p className="font-serif leading-5">{c.title}</p>
          <p className="text-xs text-muted-foreground">
            {c.curator} · {c.slugs.length} records
          </p>
        </li>
      ))}
    </ul>
  );
}

interface RecordSidebarProps {
  record: HeritageRecord;
  picks: HeritageRecord[];
}

export function RecordSidebar({ record, picks }: RecordSidebarProps) {
  const s = selectSidebar(SIDEBAR_DUMMY, record);
  const appLink = "block border px-4 py-2 text-center text-sm hover:text-accent";
  return (
    <aside className="space-y-8" aria-label="Sidebar">
      <a
        href={`${APP_URL}/contribute`}
        className="block bg-primary px-4 py-3 text-center text-sm text-primary-foreground hover:bg-primary-container"
      >
        Contribute to this record
      </a>

      <SidebarBlock id="feature-h" title="Featured">
        <Link href={s.feature.href} className="block border bg-surface-low p-4 hover:border-accent">
          <p className="font-serif text-lg leading-6">{s.feature.title}</p>
          <p className="mt-1 text-sm text-muted-foreground">{s.feature.blurb}</p>
        </Link>
      </SidebarBlock>

      {s.editorial.length > 0 && (
        <SidebarBlock id="editorial-h" title="Editorial collections">
          <CollectionList collections={s.editorial} />
        </SidebarBlock>
      )}

      <SidebarBlock id="community-h" title="Community collections" placeholder>
        {s.community.length > 0 && <CollectionList collections={s.community} />}
        <a href={`${APP_URL}/contribute`} className={appLink}>
          Create a collection in the app
        </a>
      </SidebarBlock>

      <SidebarBlock id="quiz-h" title="Quizzes" placeholder>
        {s.quizzes.length > 0 && (
          <ul className="divide-y border bg-surface-low">
            {s.quizzes.map((q) => (
              <li key={q.id} className="p-3">
                <p className="font-serif leading-5">{q.title}</p>
                <p className="text-xs text-muted-foreground">{q.questionCount} questions · coming soon</p>
              </li>
            ))}
          </ul>
        )}
        <a href={`${APP_URL}/contribute`} className={appLink}>
          Write a quiz in the app
        </a>
      </SidebarBlock>

      {picks.length > 0 && (
        <SidebarBlock id="picks-h" title="More to explore">
          <ul className="space-y-3">
            {picks.map((r) => (
              <li key={r.slug}>
                <Link href={`/heritage/${r.slug}`} className="block font-serif leading-5 hover:text-accent">
                  {r.name}
                </Link>
              </li>
            ))}
          </ul>
        </SidebarBlock>
      )}
    </aside>
  );
}
