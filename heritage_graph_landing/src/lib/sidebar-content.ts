import type { HeritageCategory } from "./heritage-record";

export interface SidebarFeature {
  title: string;
  blurb: string;
  href: string;
}

export interface SidebarCollection {
  id: string;
  title: string;
  curator: string;
  /** Slugs of records in the collection. */
  slugs: string[];
}

export interface SidebarQuiz {
  id: string;
  title: string;
  questionCount: number;
  categories: HeritageCategory[];
}

export interface SidebarContent {
  feature: SidebarFeature;
  featureBySlug: Record<string, SidebarFeature>;
  editorial: SidebarCollection[];
  community: SidebarCollection[];
  quizzes: SidebarQuiz[];
}

export interface SidebarSelection {
  feature: SidebarFeature;
  editorial: SidebarCollection[];
  community: SidebarCollection[];
  quizzes: SidebarQuiz[];
}

interface SidebarSubject {
  slug: string;
  category: HeritageCategory;
}

/** Stable partition: matching items first, original order kept within each group. */
function matchesFirst<T>(items: T[], test: (item: T) => boolean): T[] {
  return [...items.filter(test), ...items.filter((i) => !test(i))];
}

export function selectSidebar(
  content: SidebarContent,
  subject: SidebarSubject,
  limit = 3,
): SidebarSelection {
  const holdsRecord = (c: SidebarCollection) => c.slugs.includes(subject.slug);
  return {
    feature: content.featureBySlug[subject.slug] ?? content.feature,
    editorial: matchesFirst(content.editorial, holdsRecord).slice(0, limit),
    community: matchesFirst(content.community, holdsRecord).slice(0, limit),
    quizzes: matchesFirst(content.quizzes, (q) => q.categories.includes(subject.category)).slice(0, limit),
  };
}
