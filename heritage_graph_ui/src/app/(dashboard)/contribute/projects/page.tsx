"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  IconPlus,
  IconFolders,
  IconGitFork,
  IconArrowRight,
  IconFileCheck,
  IconArchive,
  IconQuote,
} from "@tabler/icons-react";
import { fadeInUp, staggerContainer, scaleIn, glassCard } from "@/lib/design";
import { getApiErrorMessage } from "@/lib/api-client";
import {
  listProjectsPage,
  PROJECT_STATE_LABELS,
  type ProjectSummary,
} from "@/lib/projects-api";
import { ListPager } from "@/components/list-pager";
import { ListError } from "@/components/list-states";
import { useListState } from "@/hooks/use-list-state";
import { toListPage, usePagedList } from "@/hooks/use-paged-list";
import { ListFilter, ListSearch } from "@/components/list-controls";
import { ProjectCardSkeleton } from "@/components/projects/project-card-skeleton";

const STATE_COLORS: Record<string, string> = {
  draft: "bg-muted text-muted-foreground",
  in_review: "bg-warning-soft text-warning",
  needs_revision: "bg-warning-soft text-warning",
  approved: "bg-success/10 text-success",
  merged: "bg-primary/10 text-primary dark:bg-primary/10 dark:text-primary",
  withdrawn: "bg-destructive/10 text-destructive",
};

function ProjectCardActions({ project }: { project: ProjectSummary }) {
  const router = useRouter();

  switch (project.state) {
    case "draft":
      return (
        <>
          <Button
            size="sm"
            variant="default"
            className="gap-1 text-xs"
            onClick={(e) => {
              e.stopPropagation();
              router.push(`/contribute/projects/${project.slug}`);
            }}
          >
            Continue <IconArrowRight className="w-3.5 h-3.5" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="gap-1 text-xs"
            onClick={(e) => {
              e.stopPropagation();
              router.push(`/contribute/projects/${project.slug}`);
            }}
          >
            <IconFileCheck className="w-3.5 h-3.5" /> Open Merge Request
          </Button>
        </>
      );
    case "in_review":
    case "needs_revision":
      return (
        <Button
          size="sm"
          variant="outline"
          className="gap-1 text-xs"
          onClick={(e) => {
            e.stopPropagation();
            router.push(`/contribute/projects/${project.slug}`);
          }}
        >
          View <IconArrowRight className="w-3.5 h-3.5" />
        </Button>
      );
    case "merged":
      return (
        <>
          <Button
            size="sm"
            variant="ghost"
            className="gap-1 text-xs"
            onClick={(e) => {
              e.stopPropagation();
              router.push(`/contribute/projects/${project.slug}`);
            }}
          >
            <IconArchive className="w-3.5 h-3.5" /> View archive
          </Button>
          {project.tags?.includes("doi") && (
            <Button size="sm" variant="outline" className="gap-1 text-xs" asChild>
              <a href="#" target="_blank" rel="noopener noreferrer">
                <IconQuote className="w-3.5 h-3.5" /> Cite dataset
              </a>
            </Button>
          )}
        </>
      );
    default:
      return null;
  }
}

function ProjectCard({ project }: { project: ProjectSummary }) {
  const router = useRouter();
  const stateColor = STATE_COLORS[project.state] ?? STATE_COLORS.draft;
  const updatedDate = new Date(project.updated_at).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  return (
    <motion.div variants={scaleIn} whileHover={{ y: -2 }} transition={{ duration: 0.2 }}>
      <div
        role="button"
        tabIndex={0}
        className={`${glassCard} p-5 cursor-pointer transition-all duration-200 flex flex-col gap-3`}
        onClick={() => router.push(`/contribute/projects/${project.slug}`)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            router.push(`/contribute/projects/${project.slug}`);
          }
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-1.5 min-w-0">
            <IconFolders className="w-4 h-4 text-primary shrink-0" />
            <h3 className="font-semibold text-primary dark:text-primary line-clamp-1">
              {project.title}
            </h3>
          </div>
          <Badge className={`${stateColor} text-[11px] px-2 py-0.5 shrink-0`}>
            {PROJECT_STATE_LABELS[project.state] ?? project.state}
          </Badge>
        </div>

        {project.abstract && (
          <p className="text-sm text-muted-foreground line-clamp-2">{project.abstract}</p>
        )}

        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span>{project.entity_count} entities</span>
          <span>{project.asset_count} assets</span>
          {project.collaborator_count > 0 && (
            <span>You + {project.collaborator_count} member{project.collaborator_count !== 1 ? "s" : ""}</span>
          )}
          {project.forked_from && (
            <span className="flex items-center gap-1">
              <IconGitFork className="w-3 h-3" /> fork
            </span>
          )}
          <span className="ml-auto">Updated {updatedDate}</span>
        </div>

        <div
          className="flex flex-wrap gap-2 pt-0.5"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          role="group"
          aria-label="Project actions"
        >
          <ProjectCardActions project={project} />
        </div>
      </div>
    </motion.div>
  );
}

type ListScope = "mine" | "public";
type StateFilter = "all" | "draft" | "in_review" | "needs_revision" | "approved" | "merged" | "withdrawn";

const STATE_FILTER_LABELS: Record<StateFilter, string> = {
  all: "All states",
  draft: "Draft",
  in_review: "In Review",
  needs_revision: "Needs Revision",
  approved: "Approved",
  merged: "Merged",
  withdrawn: "Withdrawn",
};

export default function ProjectsListPage() {
  const router = useRouter();
  const { data: session, status: authStatus } = useSession();
  const t = useTranslations("list");
  const { page, pageSize, filters, setPage, setPageSize, setFilters } = useListState({
    filters: { scope: "mine", state: "all", search: "" },
  });
  const listScope: ListScope = filters.scope === "public" ? "public" : "mine";
  const { state: stateFilter, search } = filters;

  const token = (session as { accessToken?: string } | null)?.accessToken;

  const load = useCallback(
    async () =>
      toListPage(
        await listProjectsPage(token, {
          page,
          pageSize,
          search,
          visibility: listScope === "public" ? "public" : undefined,
          state: stateFilter === "all" ? undefined : stateFilter,
        }),
      ),
    [token, page, pageSize, search, listScope, stateFilter],
  );
  const { rows: projects, total, loading, error, reload } = usePagedList(token ? load : null);
  const signedOut = authStatus !== "loading" && !token;

  const skeletonGrid = (
    <div className="grid gap-4 sm:grid-cols-2">
      {[0, 1, 2, 3].map((k) => (
        <ProjectCardSkeleton key={k} />
      ))}
    </div>
  );

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <motion.div
        initial="hidden"
        animate="show"
        variants={fadeInUp}
        className={`relative overflow-hidden ${glassCard} p-6`}
      >
        <div className="absolute inset-0 bg-gradient-to-br from-hero-from via-hero-to to-hero-to opacity-90" />
        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-hero-foreground/80 text-xs font-medium flex-wrap">
              <IconFolders className="w-4 h-4" /> Contribution Projects
            </div>
            <h1 className="text-2xl font-bold text-hero-foreground">Your dossiers</h1>
            <p className="text-hero-foreground/90 text-sm">
              Collect evidence, author entities, and request review.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant={listScope === "mine" ? "default" : "secondary"}
                className={
                  listScope === "mine"
                    ? "bg-card text-primary hover:bg-primary/10"
                    : "bg-hero-foreground/15 text-hero-foreground border-hero-foreground/30 hover:bg-hero-foreground/25"
                }
                aria-pressed={listScope === "mine"}
                onClick={() => setFilters({ scope: "mine" })}
              >
                My projects
              </Button>
              <Button
                type="button"
                size="sm"
                variant={listScope === "public" ? "default" : "secondary"}
                className={
                  listScope === "public"
                    ? "bg-card text-primary hover:bg-primary/10"
                    : "bg-hero-foreground/15 text-hero-foreground border-hero-foreground/30 hover:bg-hero-foreground/25"
                }
                aria-pressed={listScope === "public"}
                onClick={() => setFilters({ scope: "public" })}
              >
                Public projects
              </Button>
            </div>
          </div>
          <Button
            onClick={() => router.push("/contribute/projects/new")}
            className="shrink-0 bg-card text-primary hover:bg-primary/10"
          >
            <IconPlus className="w-4 h-4 mr-1.5" /> New Project
          </Button>
        </div>
      </motion.div>

      <motion.div
        initial="hidden"
        animate="show"
        variants={fadeInUp}
        className="flex flex-col sm:flex-row gap-3"
      >
        <ListSearch
          value={search}
          onChange={(value) => setFilters({ search: value })}
          label={t("searchProjects")}
          className="sm:max-w-none sm:flex-1"
        />
        <ListFilter
          label={t("status")}
          value={stateFilter}
          onChange={(state) => setFilters({ state })}
          options={Object.entries(STATE_FILTER_LABELS).map(([value, label]) => ({ value, label }))}
        />
      </motion.div>

      {error ? (
        <ListError message={getApiErrorMessage(error)} onRetry={() => void reload()} />
      ) : projects === null && !signedOut ? (
        skeletonGrid
      ) : !projects?.length ? (
        <div className="text-center py-16 space-y-3">
          <IconFolders className="w-12 h-12 mx-auto text-muted-foreground/40" />
          <p className="text-muted-foreground">
            {search
              ? "No projects match your search."
              : listScope === "public"
                ? "No public projects found."
                : "You have no projects yet."}
          </p>
          {!search && listScope === "mine" && (
            <Button variant="outline" onClick={() => router.push("/contribute/projects/new")}>
              Start your first project
            </Button>
          )}
        </div>
      ) : (
        <>
          <motion.div
            id="project-list"
            initial="hidden"
            animate="show"
            variants={staggerContainer}
            className="grid gap-4 sm:grid-cols-2"
          >
            {projects.map((p) => (
              <ProjectCard key={p.id} project={p} />
            ))}
          </motion.div>
          <ListPager
            page={page}
            pageSize={pageSize}
            total={total}
            onPage={setPage}
            onPageSize={setPageSize}
            listId="project-list"
            busy={loading}
          />
        </>
      )}
    </div>
  );
}
