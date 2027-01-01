"use client";

import {
  IconBook2,
  IconCircleCheck,
  IconFileAlert,
  IconLicense,
  IconPhoto,
} from "@tabler/icons-react";
import { useTranslations } from "next-intl";

import { FilterChip } from "@/components/filter-chip";

import {
  Async,
  EmptyState,
  InsightsPage,
  PAGE_SIZE,
  Pager,
  Pill,
  Row,
  Rows,
  useInsights,
  useQuery,
} from "./shared";

const KINDS = { records: IconFileAlert, sources: IconBook2, images: IconPhoto } as const;
type Kind = keyof typeof KINDS;

interface GapData {
  count: number;
  totals: Record<Kind, number>;
  results: {
    id: string;
    name: string;
    kind?: string;
    source_type?: string;
    url: string | null;
    missing_images?: number;
  }[];
}

export function SourceGaps() {
  const t = useTranslations("adminInsights");
  const { params, page, set } = useQuery();
  const kind = (Object.keys(KINDS) as Kind[]).find((k) => k === params.get("kind")) ?? "records";
  const state = useInsights<GapData>(
    `source-gaps/?kind=${kind}&limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}`,
  );

  return (
    <InsightsPage section="gaps">
      <div role="group" aria-label={t("gaps.kindLabel")} className="flex flex-wrap gap-2">
        {(Object.keys(KINDS) as Kind[]).map((k) => (
          <FilterChip
            key={k}
            icon={KINDS[k]}
            active={kind === k}
            count={state.data?.totals[k]}
            onClick={() => set({ kind: k === "records" ? null : k })}
          >
            {t(`gaps.kinds.${k}`)}
          </FilterChip>
        ))}
      </div>
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <IconLicense aria-hidden className="mt-0.5 size-4 shrink-0" />
        {t(`gaps.notes.${kind}`)}
      </p>
      <Async state={state}>
        {(data) =>
          data.results.length === 0 ? (
            <EmptyState icon={IconCircleCheck} title={t("gaps.emptyTitle")} body={t("gaps.empty")} />
          ) : (
            <>
              <Rows>
                {data.results.map((row) => (
                  <Row
                    key={`${row.kind ?? row.source_type}-${row.id}`}
                    icon={KINDS[kind]}
                    tone="action"
                    title={row.name}
                    href={
                      kind === "sources" ? `/platform-admin/sources?source=${row.id}` : row.url
                    }
                  >
                    <div className="flex flex-wrap gap-1.5">
                      <Pill>{row.kind ?? row.source_type}</Pill>
                      {row.missing_images ? (
                        <Pill tone="action" icon={IconPhoto}>
                          {t("gaps.missingImages", { count: row.missing_images })}
                        </Pill>
                      ) : null}
                    </div>
                  </Row>
                ))}
              </Rows>
              <Pager total={data.count} busy={state.busy} />
            </>
          )
        }
      </Async>
    </InsightsPage>
  );
}
