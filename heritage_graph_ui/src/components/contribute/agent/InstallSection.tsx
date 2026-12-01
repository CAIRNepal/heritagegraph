"use client";

import { useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  AGENT_IDS,
  AGENT_NAMES,
  HG_SKILL_REF,
  buildInstallCommand,
  type AgentId,
  type InstallScope,
} from "@/lib/agent-contribution/constants";
import { CommandBlock } from "./CommandBlock";

export function InstallSection() {
  const t = useTranslations("agentContribute.install");
  const uid = useId();
  const [agent, setAgent] = useState<AgentId>("claude-code");
  const [scope, setScope] = useState<InstallScope>("project");
  const [yes, setYes] = useState(false);

  const command = useMemo(
    () => buildInstallCommand({ agent, scope, yes }),
    [agent, scope, yes]
  );

  return (
    <section className="space-y-4" aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`} className="text-lg font-semibold">
        {t("heading")}
      </h2>

      <div className="grid gap-5 sm:grid-cols-2">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t("agentLabel")}</legend>
          <RadioGroup
            value={agent}
            onValueChange={(v) => setAgent(v as AgentId)}
            className="gap-2"
          >
            {AGENT_IDS.map((id) => (
              <div key={id} className="flex items-center gap-2">
                <RadioGroupItem value={id} id={`${uid}-agent-${id}`} />
                <Label htmlFor={`${uid}-agent-${id}`} translate="no">
                  {AGENT_NAMES[id]}
                </Label>
              </div>
            ))}
          </RadioGroup>
        </fieldset>

        <div className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t("scopeLabel")}</legend>
            <RadioGroup
              value={scope}
              onValueChange={(v) => setScope(v as InstallScope)}
              className="gap-2"
            >
              <div className="flex items-center gap-2">
                <RadioGroupItem value="project" id={`${uid}-scope-project`} />
                <Label htmlFor={`${uid}-scope-project`}>{t("scopeProject")}</Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="global" id={`${uid}-scope-global`} />
                <Label htmlFor={`${uid}-scope-global`}>{t("scopeGlobal")}</Label>
              </div>
            </RadioGroup>
          </fieldset>

          <div className="flex items-start gap-2">
            <Checkbox
              id={`${uid}-yes`}
              checked={yes}
              onCheckedChange={(v) => setYes(v === true)}
            />
            <div className="space-y-0.5">
              <Label htmlFor={`${uid}-yes`}>{t("yesLabel")}</Label>
              <p className="text-xs text-muted-foreground">{t("yesHint")}</p>
            </div>
          </div>
        </div>
      </div>

      <CommandBlock command={command} label={t("commandLabel")} />

      <ul className="space-y-1 text-sm text-muted-foreground">
        <li>{t("bootstrap")}</li>
        <li>{HG_SKILL_REF ? t("pinned", { ref: HG_SKILL_REF }) : t("unpinned")}</li>
      </ul>
    </section>
  );
}
