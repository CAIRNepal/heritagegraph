"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { SKILL_NAME } from "@/lib/agent-contribution/constants";
import { CommandBlock } from "./CommandBlock";

function Code({ children }: { children: ReactNode }) {
  return (
    <code className="bg-muted px-1 py-0.5 font-mono text-[0.85em]" translate="no">
      {children}
    </code>
  );
}

export function PrerequisitesSection() {
  const t = useTranslations("agentContribute.prereq");
  return (
    <section className="space-y-3" aria-labelledby="agent-prereq-h">
      <h2 id="agent-prereq-h" className="text-lg font-semibold">
        {t("heading")}
      </h2>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        <li>{t("node")}</li>
        <li>{t("git")}</li>
        <li>{t("python")}</li>
      </ul>
      <p className="text-sm text-muted-foreground">
        {t("doctorLead")} <Code>hg doctor</Code>
      </p>
    </section>
  );
}

export function WorkflowSection() {
  const t = useTranslations("agentContribute.workflow");
  const steps: Array<{ title: string; body: ReactNode }> = [
    { title: t("step1Title"), body: t("step1Body") },
    {
      title: t("step2Title"),
      body: t.rich("step2Body", { skill: () => <Code>{SKILL_NAME}</Code> }),
    },
    { title: t("step3Title"), body: t("step3Body") },
    { title: t("step4Title"), body: t("step4Body") },
    { title: t("step5Title"), body: t("step5Body") },
  ];
  return (
    <section className="space-y-3" aria-labelledby="agent-workflow-h">
      <h2 id="agent-workflow-h" className="text-lg font-semibold">
        {t("heading")}
      </h2>
      <ol className="space-y-4">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-3">
            <span
              className="flex size-7 shrink-0 items-center justify-center bg-primary/10 text-sm font-semibold text-primary"
              aria-hidden
            >
              {i + 1}
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="text-sm font-semibold">{s.title}</h3>
              <p className="text-sm text-muted-foreground">{s.body}</p>
              {i === 3 ? (
                <CommandBlock
                  command="hg bundle <run-dir>"
                  label={t("bundleCommandLabel")}
                />
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function QualityGatesSection() {
  const t = useTranslations("agentContribute.gates");
  return (
    <section className="space-y-3" aria-labelledby="agent-gates-h">
      <h2 id="agent-gates-h" className="text-lg font-semibold">
        {t("heading")}
      </h2>
      <p className="text-sm">{t("stages")}</p>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        <li>{t("rule1")}</li>
        <li>{t("rule2")}</li>
        <li>{t("duplicates")}</li>
        <li>
          {t("mirror")} <Code>hg sync</Code>
        </li>
        <li className="font-medium">{t("unverified")}</li>
      </ul>
    </section>
  );
}

export function PlatformProcessSection() {
  const t = useTranslations("agentContribute.process");
  return (
    <section className="space-y-3" aria-labelledby="agent-process-h">
      <h2 id="agent-process-h" className="text-lg font-semibold">
        {t("heading")}
      </h2>
      <p className="text-sm">{t("body")}</p>
      <p className="text-sm">{t("private")}</p>
      <p className="text-sm text-muted-foreground">{t("sensitivity")}</p>
    </section>
  );
}
