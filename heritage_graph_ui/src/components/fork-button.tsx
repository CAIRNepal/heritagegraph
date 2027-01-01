"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import {
  GitFork,
  Loader2,
  ExternalLink,
  Clock,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Badge } from "@/components/ui/badge";
import { RecordFieldsEditor } from "@/components/knowledge/record-fields-editor";
import { cn } from "@/lib/utils";
import { useForks, type ForkInfo } from "@/hooks/use-contributions";
import { apiFetchJson, getApiErrorMessage } from "@/lib/api-client";
import { dataApiPath } from "@/lib/api-paths";
import {
  latestRevisionData,
  proposalChanges,
  proposalFields,
  proposalValues,
  typedRecord,
  type ProposalField,
  type ProposalValues,
} from "@/lib/knowledge/record-proposal";
import { useOntology } from "@/lib/ontology/OntologyProvider";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";

const FORK_REASONS = [
  "correction",
  "expansion",
  "source_addition",
  "translation",
  "dispute",
  "other",
] as const;

export const FORK_STATUS_COLORS: Record<string, string> = {
  active: "bg-warning-soft text-warning",
  merged: "bg-success/10 text-success",
  promoted: "bg-primary/10 text-primary dark:bg-primary/10 dark:text-primary",
  rejected: "bg-destructive/10 text-destructive",
};

export const FORK_REASON_COLORS: Record<string, string> = {
  correction: "bg-warning-soft text-warning",
  translation: "bg-primary/10 text-primary dark:bg-primary/10 dark:text-primary",
  expansion: "bg-primary/10 text-primary dark:bg-primary/10 dark:text-primary",
  source_addition: "bg-success/10 text-success",
  dispute: "bg-destructive/10 text-destructive",
  other: "bg-muted text-foreground",
};

// ─── Fork Button ────────────────────────────────────────────────────

interface ForkButtonProps {
  entityId: string;
  entityName: string;
  className?: string;
  variant?: "default" | "ghost" | "outline";
  size?: "sm" | "default";
}

/**
 * Propose another version of a contribution: say what kind of change it is,
 * change the facts, send it to review. Signed-out visitors are sent to sign in
 * and come back to the same page.
 */
export function ForkButton({
  entityId,
  entityName,
  className,
  variant = "outline",
  size = "sm",
}: ForkButtonProps) {
  const t = useTranslations("recordActions.fork");
  const { status } = useSession();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const label = (
    <>
      <GitFork className="h-3.5 w-3.5" aria-hidden />
      {t("button")}
    </>
  );

  if (status === "unauthenticated") {
    return (
      <Button asChild variant={variant} size={size} className={cn("gap-1.5", className)}>
        <Link href={`/auth/login?callbackUrl=${encodeURIComponent(pathname ?? "/")}`}>{label}</Link>
      </Button>
    );
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant={variant}
          size={size}
          className={cn("gap-1.5", className)}
          disabled={status === "loading"}
        >
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent className="field-scope flex max-h-[88vh] flex-col gap-0 p-0 sm:max-w-2xl">
        <DialogHeader className="border-b border-border p-6 pr-12 text-left">
          <DialogTitle className="text-balance">{t("title", { name: entityName })}</DialogTitle>
          <DialogDescription>{t("intro")}</DialogDescription>
        </DialogHeader>
        <ForkForm entityId={entityId} onCancel={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

type ForkFormState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; fields: ProposalField[]; original: ProposalValues };

/** Mounted while the dialog is open, so every opening starts from the live record. */
function ForkForm({ entityId, onCancel }: { entityId: string; onCancel: () => void }) {
  const t = useTranslations("recordActions.fork");
  const tEditor = useTranslations("recordActions.editor");
  const router = useRouter();
  const formId = useId();
  const { data: session } = useSession();
  const token = session?.accessToken;
  const { getOntologyClass } = useOntology();
  const { forkEntity } = useForks();

  const [state, setState] = useState<ForkFormState>({ phase: "loading" });
  const [values, setValues] = useState<ProposalValues>({});
  const [reasonTag, setReasonTag] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const record = await apiFetchJson<Record<string, unknown>>(
          `${dataApiPath("cultural-entities", entityId)}/`,
          { headers: token ? { Authorization: `Bearer ${token}` } : {} },
        );
        if (cancelled) return;
        const data = { description: record.description, category: record.category, ...latestRevisionData(record) };
        const cls = getOntologyClass(typedRecord(record)?.domain ?? "entity");
        const fields = proposalFields(cls, data, tEditor("source"));
        const original = proposalValues(fields, data);
        setValues(original);
        setState({ phase: "ready", fields, original });
      } catch (err) {
        if (!cancelled) setState({ phase: "error", message: getApiErrorMessage(err, t("loadFailed")) });
      }
    })();
    return () => {
      cancelled = true;
    };
    // The form is filled once per opening; a background session refresh must not
    // overwrite what the contributor has typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityId]);

  const changes = state.phase === "ready" ? proposalChanges(state.original, values) : {};
  const count = Object.keys(changes).length;
  const missing = !reasonTag ? t("needReason") : count === 0 ? t("needChange") : null;

  const submit = async () => {
    setSending(true);
    try {
      const fork = await forkEntity(entityId, note.trim(), reasonTag, changes);
      toast.success(t("sent"));
      router.push(`/contribute/my-contributions/entity/${fork.forked_entity_id}?submitted=1`);
    } catch (err) {
      toast.error(t("failed"), { description: getApiErrorMessage(err, t("failedHint")) });
      setSending(false);
    }
  };

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        if (!missing && !sending) void submit();
      }}
    >
      <div className="min-h-0 flex-1 space-y-7 overflow-y-auto p-6">
        <fieldset className="space-y-3">
          <legend id={`${formId}-reason`} className="text-sm font-semibold">{t("reasonHeading")}</legend>
          <RadioGroup
            value={reasonTag}
            onValueChange={setReasonTag}
            aria-labelledby={`${formId}-reason`}
            className="grid gap-2 sm:grid-cols-2"
          >
            {FORK_REASONS.map((key) => (
              <Label
                key={key}
                htmlFor={`${formId}-${key}`}
                className={cn(
                  "flex cursor-pointer items-center gap-2.5 border p-3 text-sm font-normal transition-colors",
                  reasonTag === key ? "border-primary bg-primary/5" : "border-border hover:border-foreground",
                )}
              >
                <RadioGroupItem value={key} id={`${formId}-${key}`} />
                {t(`reasons.${key}`)}
              </Label>
            ))}
          </RadioGroup>
        </fieldset>

        <section aria-labelledby={`${formId}-changes`} className="space-y-3">
          <div>
            <h3 id={`${formId}-changes`} className="text-sm font-semibold">{t("changesHeading")}</h3>
            <p className="text-sm text-muted-foreground">{t("changesHint")}</p>
          </div>
          {state.phase === "loading" ? (
            <p role="status" className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              {t("loading")}
            </p>
          ) : state.phase === "error" ? (
            <p role="alert" className="border border-destructive/40 bg-destructive/5 p-3 text-sm">
              {state.message}
            </p>
          ) : (
            <RecordFieldsEditor
              idPrefix={`${formId}-field`}
              fields={state.fields}
              values={values}
              changed={changes}
              onChange={(key, value) => setValues((v) => ({ ...v, [key]: value }))}
              disabled={sending}
            />
          )}
        </section>

        <div className="space-y-1.5">
          <Label htmlFor={`${formId}-message`} className="text-sm font-semibold">{t("noteHeading")}</Label>
          <Textarea
            id={`${formId}-message`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("notePlaceholder")}
            rows={3}
            disabled={sending}
          />
        </div>
        <p className="text-xs text-muted-foreground">{t("licence")}</p>
      </div>

      <DialogFooter className="items-center border-t border-border p-4 sm:px-6">
        <p aria-live="polite" className="text-sm text-muted-foreground sm:mr-auto">
          {state.phase === "ready" ? missing ?? t("changeCount", { count }) : null}
        </p>
        <Button type="button" variant="outline" onClick={onCancel} disabled={sending}>
          {t("cancel")}
        </Button>
        <Button type="submit" disabled={state.phase !== "ready" || !!missing || sending}>
          {sending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden /> : null}
          {t("submit")}
        </Button>
      </DialogFooter>
    </form>
  );
}

// ─── Fork List ──────────────────────────────────────────────────────

interface ForkListProps {
  entityId: string;
  className?: string;
}

export function ForkList({ entityId, className }: ForkListProps) {
  const { listForks } = useForks();
  const [forks, setForks] = useState<ForkInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const loadForks = async () => {
    setLoading(true);
    try {
      const data = await listForks(entityId);
      setForks(data);
      setLoaded(true);
    } catch {
      toast.error("Failed to load forks");
    } finally {
      setLoading(false);
    }
  };

  if (!loaded) {
    return (
      <Button
        variant="ghost"
        size="sm"
        onClick={loadForks}
        disabled={loading}
        className={cn("gap-1.5 text-xs text-muted-foreground", className)}
      >
        {loading ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <GitFork className="h-3 w-3" />
        )}
        Show Forks
      </Button>
    );
  }

  if (forks.length === 0) {
    return (
      <p className={cn("text-sm text-muted-foreground", className)}>
        No forks yet.
      </p>
    );
  }

  return (
    <div className={cn("space-y-3", className)}>
      <div className="flex items-center gap-2">
        <GitFork className="h-4 w-4" />
        <h4 className="text-sm font-medium">
          Forks ({forks.length})
        </h4>
      </div>
      <div className="space-y-2">
        {forks.map((fork) => (
          <a
            key={fork.id}
            href={`/knowledge/entity/view/${fork.forked_entity_id}`}
            className="flex items-start gap-3 border p-3 text-sm hover:bg-muted/50 transition-colors"
          >
            <GitFork className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-medium truncate">
                  {fork.forked_entity_name || "Forked contribution"}
                </span>
                <Badge className={cn("text-[10px] shrink-0 border-0", FORK_STATUS_COLORS[fork.fork_status] || FORK_STATUS_COLORS.active)}>
                  {fork.fork_status_display || fork.fork_status || "Active"}
                </Badge>
                {fork.fork_reason_tag && fork.fork_reason_tag !== "other" && (
                  <Badge className={cn("text-[10px] shrink-0 border-0", FORK_REASON_COLORS[fork.fork_reason_tag] || FORK_REASON_COLORS.other)}>
                    {fork.fork_reason_tag_display || fork.fork_reason_tag}
                  </Badge>
                )}
              </div>
              {fork.reason && (
                <p className="text-xs text-muted-foreground">{fork.reason}</p>
              )}
              {fork.diff_field_count > 0 && (
                <p className="text-xs text-muted-foreground">
                  {fork.diff_field_count} field{fork.diff_field_count !== 1 ? "s" : ""} changed
                  {fork.diff_summary && Object.keys(fork.diff_summary).length > 0 && (
                    <span className="ml-1">
                      ({Object.keys(fork.diff_summary).slice(0, 3).join(", ")}
                      {Object.keys(fork.diff_summary).length > 3 ? ", ..." : ""})
                    </span>
                  )}
                </p>
              )}
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <User className="h-3 w-3" />
                  {fork.forked_by?.username || "Unknown"}
                </span>
                <span className="flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {fork.created_at
                    ? formatDistanceToNow(new Date(fork.created_at), {
                        addSuffix: true,
                      })
                    : ""}
                </span>
              </div>
            </div>
            <ExternalLink className="h-3.5 w-3.5 shrink-0 mt-1 text-muted-foreground" />
          </a>
        ))}
      </div>
    </div>
  );
}
