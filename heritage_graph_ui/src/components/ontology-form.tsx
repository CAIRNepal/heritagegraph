"use client";

import React, { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { ChoiceCards } from "@/components/ontology-form/choice-cards";
import { QuestionFlow, type FlowQuestion } from "@/components/ontology-form/question-flow";
import { RelatedCreateSheet } from "@/components/ontology-form/related-create-sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CompletenessMeter } from "@/components/ontology-form/completeness-meter";
import { OntologyVersionNote } from "@/components/ontology-form/ontology-version-note";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { BookCitationHelper } from "@/components/contribute/aids/book-citation";
import { DateAids } from "@/components/contribute/aids/date-fields";
import { useSubmissionExtras } from "@/components/contribute/support/submission-extras";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { ContributorTermsDialog } from "@/components/contribute/contributor-terms-dialog";
import { fetchContributorConsent, type ContributorConsent } from "@/lib/contributor-consent";
import {
  EMPTY_SOURCE_ANSWER,
  SourcePrompt,
  sourceAnswerComplete,
  sourceAnswerPayload,
  type SourceAnswer,
} from "@/components/contribute/source-prompt";

import type { OntologyClass, OntologyField } from "@/lib/ontology/types";
import { apiFetchJson, getApiErrorMessage, isApiError } from "@/lib/api-client";
import { EntitySearch, type SearchResult } from "@/components/contribute/entity-search";
import { DuplicateContributionAlert } from "@/components/contribute/duplicate-contribution-alert";
import { ContributeIntentNote } from "@/components/contribute/contribute-intent-note";
import { intentFieldKey, parseContributeIntent } from "@/lib/contribute-intent";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { getPublicApiUrl } from "@/lib/api-base";
import {
  appendResumePickParams,
  decodeResumeTarget,
  encodeResumeTarget,
  stripContributeFlowKeys,
  stripResumePickKeys,
} from "@/lib/contribute-resume";
import {
  buildOntologyFormPayload,
  mapCidocRecordToFormData,
} from "@/lib/ontology/ontology-edit-helpers";
import { useOntology } from "@/lib/ontology/OntologyProvider";
import { validatePayloadAgainstRegistrySchema } from "@/lib/ontology/validate-registry-payload";
import {
  validateRequiredFields,
  validateRequiredFieldsForFieldKeys,
} from "@/lib/ontology/useValidation";
import {
  buildOntologyFormDraftStorageKey,
  clearOntologyFormDraft,
  loadOntologyFormDraft,
  saveOntologyFormDraft,
} from "@/lib/ontology/form-drafts";
import {
  deriveFormGraph,
  formGraphToJsonLd,
  inferRootLabel,
} from "@/lib/ontology/form-graph";
import { OntologyFormGraphPreview } from "@/components/ontology-form/form-graph-preview";
import { OntologyFormPreviewCard } from "@/components/ontology-form/preview-card";
import { FieldLanguageChips, RecordLanguageField } from "@/components/ontology-form/language-fields";
import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertCircle, Sparkles } from "lucide-react";
import { FieldHelpHint } from "@/components/ontology/FieldHelpHint";
import { getDateQuickPicks, DATE_FORMAT_LEGEND } from "@/lib/ontology/date-format";
import { HeritageDocumentUpload } from "@/components/ocr/heritage-document-upload";
import { OcrSuggestionBadge } from "@/components/ocr/ocr-suggestion-badge";
import { GeoPointField } from "@/components/ontology-form/geo-point-field";
import Link from "next/link";
import { getContributePathForRegistryKey } from "@/lib/ontology/contribute-intent-routes";
import {
  INGESTION_HANDOFF_STORAGE_KEY,
  type IngestionHandoffPayload,
} from "@/lib/ingestion-api";
import type { OcrFieldSuggestion } from "@/hooks/use-heritage-ocr-suggestions";
import {
  contributeFieldRank,
  withContributePlainCopy,
  plainContributeClassLabel,
} from "@/lib/ontology/contribute-plain-copy";

/** Map `?step=` (section key or numeric index) to a valid section index and canonical URL key. */
function resolveOntologyFormStep(
  stepParam: string | null,
  sections: readonly { key: string }[]
): { index: number; canonicalKey: string } {
  if (!sections.length) return { index: 0, canonicalKey: "basic" };
  const raw = stepParam?.trim() ?? "";
  if (!raw) {
    return { index: 0, canonicalKey: sections[0].key };
  }
  const asIdx = Number.parseInt(raw, 10);
  if (
    !Number.isNaN(asIdx) &&
    Number.isFinite(asIdx) &&
    asIdx >= 0 &&
    asIdx < sections.length
  ) {
    return { index: asIdx, canonicalKey: sections[asIdx].key };
  }
  const byKey = sections.findIndex((s) => s.key === raw);
  if (byKey >= 0) {
    return { index: byKey, canonicalKey: sections[byKey].key };
  }
  return { index: 0, canonicalKey: sections[0].key };
}

/** Human-readable constraint hint ("3–200 characters", "Between 0 and 1") from
 *  the registry field's length/range bounds, so laymen know what's accepted. */
function buildFieldConstraintHint(field: OntologyField): string | null {
  if (field.type === "number" || field.type === "float") {
    const { minimum: lo, maximum: hi } = field;
    if (lo != null && hi != null) return `Between ${lo} and ${hi}`;
    if (lo != null) return `Minimum ${lo}`;
    if (hi != null) return `Maximum ${hi}`;
    return null;
  }
  if (field.type === "text" || field.type === "textarea") {
    const { minLength: lo, maxLength: hi } = field;
    if (lo != null && hi != null) return `${lo}–${hi} characters`;
    if (hi != null) return `Up to ${hi} characters`;
    if (lo != null) return `At least ${lo} characters`;
  }
  return null;
}

/**
 * Placeholder for a relation whose range has no record type to pick from. The
 * value is free text, so say what kind of text: a date for a TimeSpan, not a
 * name ("Born" used to suggest "Name, as written in your source").
 */
function freeTextRelationPlaceholder(field: OntologyField): string {
  switch (field.relationTo) {
    case "TimeSpan":
      return "A date or period, as written in your source (e.g. 1934, BS 1990, 17th century)";
    case "Material":
      return field.multivalued ? "Materials, separated by commas" : "Material, e.g. brick, wood, bronze";
    case "Technique":
      return field.multivalued ? "Techniques, separated by commas" : "Technique, e.g. lost-wax casting";
    default:
      return field.multivalued ? "Names, separated by commas" : "Name, as written in your source";
  }
}

function FieldRenderer({
  field,
  value,
  onChange,
  disabled = false,
  hasError,
  errorMessage,
  onAssistClick,
  assistPending,
  assistConfidence,
  showOntologyHint = false,
  getRelatedOntologyClass,
  getFullFormRelationHref,
  apiBaseUrl,
  presentation = "default",
  onCreateRelated,
}: {
  field: OntologyField;
  value: any;
  onChange: (key: string, value: any) => void;
  disabled?: boolean;
  hasError?: boolean;
  errorMessage?: string;
  onAssistClick?: () => void;
  assistPending?: boolean;
  assistConfidence?: number;
  showOntologyHint?: boolean;
  getRelatedOntologyClass?: (f: OntologyField) => OntologyClass | undefined;
  /** When inline authoring is on: URL to open the full contribute form for the related type (with resume). */
  getFullFormRelationHref?: (f: OntologyField) => string | null;
  apiBaseUrl?: string;
  /** "question": one field per screen, large label, choices as lettered cards. */
  presentation?: "default" | "question";
  /** Open the related type's form in a drawer to create the record to link. */
  onCreateRelated?: (field: OntologyField, query: string) => void;
}) {
  const t = useTranslations("contribute.questionFlow");
  const id = `field-${field.key}`;
  const labelId = `${id}-label`;
  const asQuestion = presentation === "question";
  const errorRing = hasError
    ? "ring-2 ring-destructive border-destructive/30"
    : "";

  const labelEl = (
    <div className={cn("flex items-start justify-between gap-3", asQuestion && "mb-2")}>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <Label
          id={labelId}
          htmlFor={id}
          className={cn(
            asQuestion && "font-serif text-2xl font-semibold leading-snug md:text-3xl",
            hasError && "text-destructive"
          )}
        >
          {field.label}
          {field.required && <span className="text-destructive ml-0.5">*</span>}
        </Label>
        {assistConfidence != null && assistConfidence >= 0 ? (
          <OcrSuggestionBadge confidence={assistConfidence} className="shrink-0" />
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {onAssistClick ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0"
            onClick={onAssistClick}
            disabled={Boolean(disabled) || assistPending}
            aria-label={`Suggest value for ${field.label}`}
            title="AI suggest (uses current form values)"
          >
            <Sparkles className="h-4 w-4" />
          </Button>
        ) : null}
        <FieldHelpHint
          help={field.help}
          slotUri={showOntologyHint ? field.slot_uri : undefined}
          label={field.label}
        />
      </div>
    </div>
  );

  // The ontology describes `note` as "description, reason, verification
  // notes", but it is published as the record's public description. Say so,
  // so private remarks go to the reviewer, not into the graph.
  const helpText =
    field.key === "note"
      ? "Published with the record as its description. Remarks meant only for reviewers belong in your source description."
      : field.description;
  const constraintHint = buildFieldConstraintHint(field);

  const descEl =
    helpText || field.example || constraintHint ? (
      <div className="mb-1.5 space-y-0.5">
        {helpText ? (
          <p className="text-xs text-muted-foreground">{helpText}</p>
        ) : null}
        {field.example ? (
          <p className="text-xs italic text-muted-foreground/90">
            Example: {field.example}
          </p>
        ) : null}
        {constraintHint ? (
          <p className="text-xs text-muted-foreground/80">{constraintHint}</p>
        ) : null}
      </div>
    ) : null;

  const errorFooter = errorMessage ? (
    <p className="text-xs text-destructive" role="alert">
      {errorMessage}
    </p>
  ) : null;

  switch (field.type) {
    case "textarea":
      return (
        <div className="space-y-1">
          {labelEl}
          {descEl}
          {/* dir="auto": Ottoman typed in Arabic script runs right-to-left (ADR 0003). */}
          <Textarea
            id={id}
            dir="auto"
            value={value || ""}
            onChange={(e) => onChange(field.key, e.target.value)}
            placeholder={field.placeholder}
            rows={3}
            disabled={disabled}
            className={errorRing}
          />
          {errorFooter}
        </div>
      );

    case "select": {
      const opts = field.options || [];
      const noChoices = opts.length === 0;
      if (asQuestion && !noChoices) {
        return (
          <div className="space-y-1">
            {labelEl}
            {descEl}
            <ChoiceCards
              labelledBy={labelId}
              options={opts}
              selected={value ? [String(value)] : []}
              onToggle={(v) => onChange(field.key, v === value ? "" : v)}
              disabled={disabled}
              hasError={hasError}
            />
            {errorFooter}
          </div>
        );
      }
      return (
        <div className="space-y-1">
          {labelEl}
          {descEl}
          {noChoices ? (
            <p className="text-xs text-warning-on-soft border border-warning/30 bg-warning-soft px-2 py-1.5">
              No choices were loaded for this dropdown (
              {field.enum_range ? (
                <>
                  enum <code className="font-mono">{field.enum_range}</code>
                </>
              ) : (
                "unknown enum"
              )}
              ). The schema snapshot may be incomplete, or the enum has no permissible values.
              Try refreshing; if it persists, the ontology needs to be regenerated (
              <code className="font-mono">make ontology</code>).
            </p>
          ) : null}
          <Select
            value={value || ""}
            onValueChange={(v) => onChange(field.key, v)}
            disabled={disabled || noChoices}
          >
            <SelectTrigger className={errorRing}>
              <SelectValue
                placeholder={
                  noChoices
                    ? "No options available"
                    : `Select ${field.label.toLowerCase()}`
                }
              />
            </SelectTrigger>
            <SelectContent>
              {opts.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {errorFooter}
        </div>
      );
    }

    case "number":
    case "float":
      return (
        <div className="space-y-1">
          {labelEl}
          {descEl}
          <Input
            id={id}
            type="number"
            step={field.type === "float" ? "0.01" : undefined}
            value={value ?? ""}
            onChange={(e) =>
              onChange(
                field.key,
                e.target.value === "" ? null : Number(e.target.value)
              )
            }
            placeholder={field.placeholder}
            disabled={disabled}
            className={errorRing}
          />
          {errorFooter}
        </div>
      );

    case "url":
      return (
        <div className="space-y-1">
          {labelEl}
          {descEl}
          <Input
            id={id}
            type="url"
            value={value || ""}
            onChange={(e) => onChange(field.key, e.target.value)}
            placeholder={field.placeholder || "https://..."}
            disabled={disabled}
            className={errorRing}
          />
          {errorFooter}
        </div>
      );

    case "boolean":
      if (asQuestion) {
        const current =
          value === true ? "yes" : value === false ? "no" : null;
        return (
          <div className="space-y-1">
            {labelEl}
            {descEl}
            <ChoiceCards
              labelledBy={labelId}
              options={[
                { value: "yes", label: t("yes") },
                { value: "no", label: t("no") },
              ]}
              selected={current ? [current] : []}
              onToggle={(v) => onChange(field.key, v === "yes")}
              disabled={disabled}
              hasError={hasError}
            />
            {errorFooter}
          </div>
        );
      }
      return (
        <div className="space-y-1">
          {labelEl}
          {descEl}
          <div className="flex items-center gap-2">
            <Switch
              id={id}
              checked={Boolean(value)}
              onCheckedChange={(v) => onChange(field.key, v)}
              disabled={disabled}
            />
            <span className="text-sm text-muted-foreground">
              {value ? "Yes" : "No"}
            </span>
          </div>
          {errorFooter}
        </div>
      );

    case "multiselect": {
      const opts = field.options || [];
      const selected: string[] = Array.isArray(value)
        ? (value as string[])
        : typeof value === "string" && value
          ? value.split(",").map((s) => s.trim()).filter(Boolean)
          : [];
      const toggle = (optVal: string) => {
        const set = new Set(selected);
        if (set.has(optVal)) set.delete(optVal);
        else set.add(optVal);
        onChange(field.key, [...set]);
      };
      if (asQuestion && opts.length > 0) {
        return (
          <div className="space-y-1">
            {labelEl}
            {descEl}
            <ChoiceCards
              labelledBy={labelId}
              options={opts}
              selected={selected}
              onToggle={toggle}
              multiple
              disabled={disabled}
              hasError={hasError}
            />
            {errorFooter}
          </div>
        );
      }
      return (
        <div className="space-y-2">
          {labelEl}
          {descEl}
          <div className="space-y-2 border border-border p-3">
            {opts.map((opt) => (
              <label
                key={opt.value}
                className="flex items-center gap-2 text-sm cursor-pointer"
              >
                <Checkbox
                  checked={selected.includes(opt.value)}
                  onCheckedChange={() => toggle(opt.value)}
                  disabled={disabled}
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
          {errorFooter}
        </div>
      );
    }

    case "date":
    case "edtf_date": {
      const dateChips = getDateQuickPicks();
      return (
        <div className="space-y-1">
          {labelEl}
          {descEl}
          <div className="flex flex-wrap gap-1.5 pb-1">
            {dateChips.map((c) => (
              <Button
                key={c.value}
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                disabled={disabled}
                onClick={() => onChange(field.key, c.value)}
              >
                {c.label}
              </Button>
            ))}
          </div>
          <Input
            id={id}
            value={value || ""}
            onChange={(e) => onChange(field.key, e.target.value)}
            placeholder={field.placeholder || "e.g. 1857, 1200/1300, or 1975-05-01"}
            disabled={disabled}
            className={errorRing}
          />
          <p className="text-xs text-muted-foreground">{DATE_FORMAT_LEGEND}</p>
          <DateAids onChange={(v) => onChange(field.key, v)} disabled={disabled} />
          {errorFooter}
        </div>
      );
    }

    case "geo_point":
      return (
        <div className="space-y-1">
          {labelEl}
          {descEl}
          <GeoPointField
            idPrefix={id}
            value={value}
            onChange={(next) => onChange(field.key, next)}
            disabled={disabled}
            errorRing={errorRing}
          />
          {errorFooter}
        </div>
      );

    case "media":
      return (
        <div className="space-y-1">
          {labelEl}
          {descEl}
          <Input
            id={id}
            type="file"
            accept="image/*"
            capture="environment"
            multiple={Boolean(field.multivalued)}
            disabled={disabled}
            className={errorRing}
            onChange={async (e) => {
              const files = e.target.files;
              if (!files?.length) return;
              try {
                const exifr = await import("exifr");
                const previews: { name: string; previewUrl: string; exifLat?: number; exifLng?: number }[] = [];
                for (const file of Array.from(files)) {
                  const url = URL.createObjectURL(file);
                  let exifLat: number | undefined;
                  let exifLng: number | undefined;
                  try {
                    const gps = await exifr.gps(file);
                    if (gps?.latitude != null && gps?.longitude != null) {
                      exifLat = gps.latitude;
                      exifLng = gps.longitude;
                    }
                  } catch {
                    // ignore EXIF parse errors
                  }
                  previews.push({
                    name: file.name,
                    previewUrl: url,
                    exifLat,
                    exifLng,
                  });
                }
                onChange(field.key, previews);
                const first = previews.find((p) => p.exifLat != null && p.exifLng != null);
                if (first?.exifLat != null && first?.exifLng != null) {
                  toast.message("GPS from image metadata detected — check map fields if present.");
                }
              } catch {
                toast.error("Could not read image metadata.");
              }
            }}
          />
          <p className="text-xs text-muted-foreground">
            Fieldwork capture: photos are held client-side until you wire a Media API; EXIF GPS
            is parsed when available.
          </p>
          {errorFooter}
        </div>
      );

    case "coordinates":
      return (
        <div className="space-y-1">
          {labelEl}
          {descEl}
          <div className="grid grid-cols-2 gap-2">
            <Input
              id={`${id}-lat`}
              type="text"
              value={value?.lat ?? ""}
              onChange={(e) =>
                onChange(field.key, { ...value, lat: e.target.value })
              }
              placeholder="Latitude"
              disabled={disabled}
              className={errorRing}
            />
            <Input
              id={`${id}-lng`}
              type="text"
              value={value?.lng ?? ""}
              onChange={(e) =>
                onChange(field.key, { ...value, lng: e.target.value })
              }
              placeholder="Longitude"
              disabled={disabled}
              className={errorRing}
            />
          </div>
          {errorFooter}
        </div>
      );

    case "relation": {
      if (!field.relationEndpoint) {
        // The range has no record type to pick from (Actor, TimeSpan, Material,
        // …). Take the names as written; they are kept as a sourced value.
        return (
          <div className="space-y-1">
            {labelEl}
            {descEl}
            <Input
              id={id}
              value={typeof value === "string" ? value : ""}
              onChange={(e) => onChange(field.key, e.target.value)}
              placeholder={freeTextRelationPlaceholder(field)}
              disabled={disabled}
              className={errorRing}
            />
            {errorFooter}
          </div>
        );
      }
      const childClass = getRelatedOntologyClass?.(field);
      const showNested =
        Boolean(field.inlineAuthoring) &&
        Boolean(apiBaseUrl) &&
        childClass != null &&
        Boolean(field.relationEndpoint);
      const fullFormHref = getFullFormRelationHref?.(field) ?? null;
      const createInPlace =
        onCreateRelated && childClass
          ? (query: string) => onCreateRelated(field, query)
          : undefined;

      if (field.multivalued) {
        const items: SearchResult[] = Array.isArray(value)
          ? (value as SearchResult[])
          : typeof value === "string" && value.trim()
            ? value.split(",").map((s) => ({
                id: s.trim(),
                name: s.trim(),
              }))
            : [];

        const handleAdd = (entity: SearchResult | null) => {
          if (!entity) return;
          const updated = [...items];
          if (!updated.some((x) => String(x.id) === String(entity.id))) {
            updated.push({ id: entity.id, name: entity.name });
          }
          onChange(field.key, updated);
        };

        const handleRemove = (id: string | number) => {
          const updated = items.filter((x) => String(x.id) !== String(id));
          onChange(field.key, updated);
        };

        return (
          <div className="space-y-1">
            {labelEl}
            {descEl}
            {items.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {items.map((ent) => (
                  <span
                    key={String(ent.id)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-muted text-sm"
                  >
                    {ent.name}
                    {!disabled && (
                      <button
                        type="button"
                        className="text-muted-foreground hover:text-foreground text-xs ml-0.5"
                        onClick={() => handleRemove(ent.id)}
                      >
                        ✕
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}
            <EntitySearch
              label=""
              endpoint={field.relationEndpoint || ""}
              value={null}
              onSelect={handleAdd}
              placeholder={`Search ${field.label?.toLowerCase() || "entities"}...`}
              disabled={disabled}
              hasError={hasError}
              createHref={fullFormHref ?? undefined}
              createLabel={childClass?.label}
onCreateNew={createInPlace}
              searchHint={
                showNested
                  ? createInPlace
                    ? t("createInPlaceSearchHint")
                    : "No match? Use the full form below to add a record, then return here."
                  : undefined
              }
            />
            {showNested ? (
              <div className="pt-2 space-y-2 border-t border-dashed border-border">
                {fullFormHref ? (
                  <>
                    <p className="text-xs text-muted-foreground">
                      {createInPlace
                      ? t("createInPlaceHint", { type: childClass?.label ?? "record" })
                      : `Or add a new ${childClass?.label ?? "record"} with the full contribution form (your draft here is kept in this browser).`}
                    </p>
                    {disabled ? (
                      <Button type="button" variant="outline" size="sm" disabled>
                        Add new {childClass?.label ?? "record"} (full form)
                      </Button>
                    ) : (
                      createInPlace ? (
                        <Button type="button" variant="outline" size="sm" onClick={() => createInPlace("")}>
                          Add new {childClass?.label ?? "record"}
                        </Button>
                      ) : (
                        <Button type="button" variant="outline" size="sm" asChild>
                          <Link href={fullFormHref}>
                            Add new {childClass?.label ?? "record"} (full form)
                          </Link>
                        </Button>
                      )
                    )}
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Search and select existing records for this link.
                  </p>
                )}
              </div>
            ) : null}
            {errorFooter}
          </div>
        );
      }

      let selectedEntity: SearchResult | null = null;
      if (value && typeof value === "object" && value !== null && "id" in value) {
        const o = value as { id: unknown; name?: unknown };
        selectedEntity = {
          id: o.id as string | number,
          name:
            o.name != null && String(o.name).trim() !== ""
              ? String(o.name)
              : `Record ${String(o.id)}`,
        };
      } else if (value !== undefined && value !== null && value !== "") {
        const idRaw =
          typeof value === "number"
            ? value
            : /^\d+$/.test(String(value))
              ? Number(value)
              : value;
        selectedEntity = {
          id: idRaw as string | number,
          name: `Record ${String(idRaw)}`,
        };
      }

      const entitySearchEl = (
        <EntitySearch
          label=""
          endpoint={field.relationEndpoint || ""}
          value={selectedEntity}
          onSelect={(entity) =>
            onChange(
              field.key,
              entity ? { id: entity.id, name: entity.name } : ""
            )
          }
          placeholder={`Search ${field.label?.toLowerCase() || "entities"}...`}
          disabled={disabled}
          hasError={hasError}
          createHref={fullFormHref ?? undefined}
          createLabel={childClass?.label}
onCreateNew={createInPlace}
          searchHint={
            showNested
              ? "No match? Use the full form below to add a record, then return here."
              : undefined
          }
        />
      );

      if (!showNested) {
        return (
          <div className="space-y-1">
            {labelEl}
            {descEl}
            {entitySearchEl}
            {errorFooter}
          </div>
        );
      }

      return (
        <div className="space-y-1">
          {labelEl}
          {descEl}
          <div className="space-y-3">
            {entitySearchEl}
            <div className="space-y-2 border-t border-dashed border-border pt-3">
              {fullFormHref ? (
                <>
                  <p className="text-xs text-muted-foreground">
                    {createInPlace
                      ? t("createInPlaceHint", { type: childClass?.label ?? "record" })
                      : `Or add a new ${childClass?.label ?? "record"} with the full contribution form (your draft here is kept in this browser).`}
                  </p>
                  {disabled ? (
                    <Button type="button" variant="outline" size="sm" disabled>
                      Add new {childClass?.label ?? "record"} (full form)
                    </Button>
                  ) : (
                    createInPlace ? (
                      <Button type="button" variant="outline" size="sm" onClick={() => createInPlace("")}>
                        Add new {childClass?.label ?? "record"}
                      </Button>
                    ) : (
                      <Button type="button" variant="outline" size="sm" asChild>
                        <Link href={fullFormHref}>
                          Add new {childClass?.label ?? "record"} (full form)
                        </Link>
                      </Button>
                    )
                  )}
                </>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Search and select an existing record for this link.
                </p>
              )}
            </div>
          </div>
          {errorFooter}
        </div>
      );
    }

    default:
      return (
        <div className="space-y-1">
          {labelEl}
          {descEl}
          <Input
            id={id}
            dir="auto"
            value={value || ""}
            onChange={(e) => onChange(field.key, e.target.value)}
            placeholder={field.placeholder}
            disabled={disabled}
            className={errorRing}
          />
          {errorFooter}
        </div>
      );
  }
}

/**
 * Registry slots the API cannot store yet and refuses with a 400 (see
 * ASSERTION_SLOTS_NOT_STORED in cidoc_data/serializers.py). Not offered,
 * rather than offered and lost.
 */
/** Key of the closing "where is this from?" question in the question flow. */
const SOURCE_QUESTION_KEY = "__source";

/** Browser-local memory of the contributor's tiles/rows choice. */
const LAYOUT_STORAGE_KEY = "hg.contribute.layout";

const NOT_STORED_FIELDS: Record<string, readonly string[]> = {
  assertion: ["asserts_about_entity", "asserts_about_event", "was_attributed_to_agent", "supersedes_assertion"],
};

export interface OntologyFormProps {
  ontologyClass: OntologyClass;
  redirectTo?: string;
  /** URL-encoded internal path (see `encodeResumeTarget`); after successful create, redirect with pick params */
  resumeEncoded?: string | null;
  resumePickRole?: "primary" | "supporting";
  apiBaseUrl?: string;
  title?: string;
  description?: string;
  onFormControl?: (api: OntologyFormControlApi) => void;
  /** When set, shows OCR upload that applies suggestions to empty fields (requires signed-in user). */
  ocrCulturalEntityId?: string | null;
  /** Pre-selected OCR document from a project asset (applies stored field hints on load). */
  ocrUploadedDocumentId?: string | null;
  /**
   * When true, ignores URL `?id=` so embedding under pages that reuse `id` (e.g. proposal drafts)
   * never enters edit mode for this ontology endpoint.
   */
  embeddedCreateOnly?: boolean;
  /** After successful POST: invoked instead of client navigation (modal flows). */
  onContributionCreated?: (result: { id: string; label?: string }) => void;
}

export type OntologyFormControlApi = {
  mergeValues: (patch: Record<string, any>, opts?: { onlyIfEmpty?: boolean }) => void;
  getValues: () => Record<string, any>;
};

export default function OntologyForm({
  ontologyClass,
  redirectTo,
  resumeEncoded,
  resumePickRole,
  apiBaseUrl,
  title,
  description,
  onFormControl,
  ocrCulturalEntityId,
  ocrUploadedDocumentId,
  embeddedCreateOnly = false,
  onContributionCreated,
}: OntologyFormProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tFlow = useTranslations("contribute.questionFlow");
  const recordId = embeddedCreateOnly
    ? null
    : (searchParams.get("id")?.trim() || null);
  const isEditMode = Boolean(recordId);
  const extras = useSubmissionExtras();
  const { data: session, status } = useSession();
  const { registry, schemaVersion, getOntologyClass } = useOntology();
  const isSignedIn = status === "authenticated";
  const assistEnabled =
    Boolean((session as { accessToken?: string } | null)?.accessToken) &&
    ontologyClass.apiEndpoint.startsWith("/cidoc/");
  const [formData, setFormData] = useState<Record<string, any>>({});

  /** Fields whose text can also be given in other languages (ADR 0003). `name` lives in `labels`. */
  const canTranslate = (field: OntologyField) =>
    Boolean(field.translatable) &&
    !field.multivalued &&
    (field.type === "text" || field.type === "textarea");
  const languageValues = (field: OntologyField): Record<string, string> =>
    (field.key === "name" ? formData.labels : formData.translations?.[field.key]) ?? {};
  const setLanguageValues = (field: OntologyField, next: Record<string, string>) =>
    setFormData((prev) =>
      field.key === "name"
        ? { ...prev, labels: next }
        : { ...prev, translations: { ...(prev.translations ?? {}), [field.key]: next } },
    );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [touchedFields, setTouchedFields] = useState<Set<string>>(new Set());
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [editLoad, setEditLoad] = useState<"ok" | "loading" | "error">(
    isEditMode ? "loading" : "ok"
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [recordMeta, setRecordMeta] = useState<{
    id: string;
    status?: string;
    contributor?: string;
  } | null>(null);
  const [submitConfirmOpen, setSubmitConfirmOpen] = useState(false);
  // Contributor terms: asked once, before the first submission (and again when
  // the terms change). The backend refuses contributions until they are accepted.
  const [consent, setConsent] = useState<ContributorConsent | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  useEffect(() => {
    if (!isSignedIn) return;
    const token = (session as { accessToken?: string } | null)?.accessToken;
    fetchContributorConsent(token)
      .then(setConsent)
      .catch(() => setConsent(null));
  }, [isSignedIn, session]);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [suggestKey, setSuggestKey] = useState<string | null>(null);
  const [ocrFieldConfidence, setOcrFieldConfidence] = useState<Record<string, number>>({});
  const [lastOcrDocumentId, setLastOcrDocumentId] = useState<string | null>(null);
  /** Prevents double draft hydration (e.g. React StrictMode) for the same storage key. */
  const draftAppliedForKey = useRef<string | null>(null);
  /** Record id the edit loader last loaded; null while creating. */
  const ingestionHandoffAppliedRef = useRef(false);
  /** After IndexedDB draft load for new entries, so resume pick runs after draft merge. */
  const [draftHydrated, setDraftHydrated] = useState(isEditMode);

  const showFormGraphPreview =
    (typeof process.env.NEXT_PUBLIC_SHOW_FORM_GRAPH === "string" &&
      process.env.NEXT_PUBLIC_SHOW_FORM_GRAPH === "true") ||
    searchParams.get("expert") === "1";
  const showExpertFields = searchParams.get("expert") === "1";
  const [formGraphDraftId] = useState(() =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `draft-${typeof Date !== "undefined" ? Date.now() : "0"}`
  );

  const userDraftKey = useMemo(() => {
    const u = session?.user as
      | { email?: string | null; name?: string | null }
      | undefined;
    return (u?.email || u?.name || "anon").trim() || "anon";
  }, [session]);

  const draftStorageKey = useMemo(
    () =>
      buildOntologyFormDraftStorageKey({
        userKey: userDraftKey,
        ontologyClassKey: ontologyClass.key,
        mode: isEditMode ? "edit" : "new",
        recordId,
      }),
    [userDraftKey, ontologyClass.key, isEditMode, recordId]
  );

  const resolveRelatedOntologyClass = useCallback(
    (f: OntologyField) =>
      f.relationRegistryKey
        ? getOntologyClass(f.relationRegistryKey)
        : undefined,
    [getOntologyClass]
  );

  const baseUrl = useMemo(
    () => apiBaseUrl || getPublicApiUrl(),
    [apiBaseUrl]
  );
  const endpoint = `${baseUrl}${ontologyClass.apiEndpoint}`;

  const semanticFormGraphBundle = useMemo(() => {
    if (!showFormGraphPreview) return null;
    const rootLabel = inferRootLabel(ontologyClass, formData);
    const graph = deriveFormGraph({
      ontologyClass,
      formData,
      recordId,
      draftLocalId: formGraphDraftId,
      rootLabel,
    });
    const jsonLd = formGraphToJsonLd(graph, ontologyClass);
    return { graph, jsonLd };
  }, [
    showFormGraphPreview,
    ontologyClass,
    formData,
    recordId,
    formGraphDraftId,
  ]);

  const formGraphPanel =
    semanticFormGraphBundle !== null ? (
      <OntologyFormGraphPreview
        graph={semanticFormGraphBundle.graph}
        jsonLd={semanticFormGraphBundle.jsonLd}
      />
    ) : null;

  // The session and the query string change while someone is typing (tab refocus,
  // token refresh, moving between steps). Read them through a ref so that only a
  // different record or type resets the form; anything else would erase the input.
  const accessToken = (session as { accessToken?: string } | null)?.accessToken;
  const loadContext = useRef({ accessToken, ontologyClass, pathname, router, searchParams });
  useEffect(() => {
    loadContext.current = { accessToken, ontologyClass, pathname, router, searchParams };
  });

  useEffect(() => {
    if (recordId) return;
    setFormData({});
    setEditLoad("ok");
    setLoadError(null);
    setRecordMeta(null);
  }, [recordId, ontologyClass.key]);

  const hasToken = Boolean(accessToken);
  useEffect(() => {
    if (!recordId) return;
    const { accessToken: token, ontologyClass, pathname, router } = loadContext.current;
    let cancelled = false;
    (async () => {
      setEditLoad("loading");
      setLoadError(null);
      try {
        const url = `${baseUrl}${ontologyClass.apiEndpoint}${encodeURIComponent(recordId)}/`;
        const data = await apiFetchJson<Record<string, unknown>>(url, {
          headers: {
            Accept: "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        });
        if (cancelled) return;
        const knownSource =
          data.source && typeof data.source === "object"
            ? (data.source as { id: string | number; name?: string })
            : data.source
              ? { id: data.source as string, name: String(data.source) }
              : null;
        setFormData({
          ...mapCidocRecordToFormData(ontologyClass, data),
          __source: {
            ...EMPTY_SOURCE_ANSWER,
            citation: typeof data.source_citation === "string" ? data.source_citation : "",
            source: knownSource ? { id: knownSource.id, name: knownSource.name ?? String(knownSource.id) } : null,
          },
        });
        setRecordMeta({
          id: String(recordId),
          status: typeof data.status === "string" ? data.status : undefined,
          contributor:
            typeof data.contributor === "string" ? data.contributor : undefined,
        });
        setEditLoad("ok");
        const loadedSections = ontologyClass.sections || [{ key: "basic" }];
        if (loadedSections.length > 1 && pathname) {
          const p = new URLSearchParams(loadContext.current.searchParams.toString());
          p.set("step", loadedSections[0].key);
          router.replace(`${pathname}?${p.toString()}`, { scroll: false });
        }
      } catch (e) {
        if (cancelled) return;
        setLoadError(
          getApiErrorMessage(e, "Could not load this record for editing.")
        );
        setFormData({});
        setRecordMeta(null);
        setEditLoad("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [baseUrl, ontologyClass.key, recordId, hasToken, registry.schema_version]);
  const postSubmitPath =
    redirectTo || `/knowledge/${ontologyClass.key}`;

  const sortedFields = useMemo(
    () =>
      [...ontologyClass.fields]
        .filter((f) => !NOT_STORED_FIELDS[ontologyClass.key]?.includes(f.key))
        .map(
          (f) =>
            withContributePlainCopy(f, {
              showExpertFields,
              classKey: ontologyClass.key,
            }) ?? null
        )
        .filter((f): f is NonNullable<typeof f> => f != null)
        .sort(
          (a, b) =>
            contributeFieldRank(a) - contributeFieldRank(b) ||
            (a.order ?? 99) - (b.order ?? 99)
        ),
    [ontologyClass.fields, ontologyClass.key, showExpertFields]
  );

  const visibleSortedFields = sortedFields;

  const sections = useMemo(
    () => ontologyClass.sections || [{ key: "basic", label: "Information" }],
    [ontologyClass.sections]
  );

  const fieldsBySection = useMemo(() => {
    const grouped: Record<string, OntologyField[]> = {};
    for (const section of sections) {
      grouped[section.key] = visibleSortedFields.filter(
        (f) => (f.section || "basic") === section.key
      );
    }
    return grouped;
  }, [visibleSortedFields, sections]);

  const hasSections = sections.length > 1;

  const currentSectionIndex = useMemo(() => {
    if (!hasSections) return 0;
    return resolveOntologyFormStep(searchParams.get("step"), sections).index;
  }, [hasSections, searchParams, sections]);

  useEffect(() => {
    // An embedded form (drawer, dialog) must not rewrite the host page's URL.
    if (embeddedCreateOnly || !hasSections || !pathname) return;
    const raw = searchParams.get("step");
    const { canonicalKey } = resolveOntologyFormStep(raw, sections);
    if (raw !== canonicalKey) {
      const p = new URLSearchParams(searchParams.toString());
      p.set("step", canonicalKey);
      router.replace(`${pathname}?${p.toString()}`, { scroll: false });
    }
  }, [embeddedCreateOnly, hasSections, pathname, router, searchParams, sections]);

  /**
   * The form is answered one question at a time, in section order. `?step=`
   * still names the current section, so links to a section keep working.
   */
  const questionFields = useMemo(() => {
    if (!hasSections) {
      const only = sections[0];
      return visibleSortedFields.map((field) => ({
        field,
        sectionKey: only?.key ?? "basic",
        sectionLabel: only?.label ?? "",
      }));
    }
    return sections.flatMap((section) =>
      (fieldsBySection[section.key] || []).map((field) => ({
        field,
        sectionKey: section.key,
        sectionLabel: section.label,
      }))
    );
  }, [hasSections, sections, visibleSortedFields, fieldsBySection]);

  const [questionIndex, setQuestionIndex] = useState(0);

  /** "tiles": one question per screen; "rows": every question listed. Same values either way. */
  const [layoutMode, setLayoutMode] = useState<"tiles" | "rows">("tiles");
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(LAYOUT_STORAGE_KEY);
      if (saved === "rows" || saved === "tiles") setLayoutMode(saved);
    } catch {
      /* storage unavailable: keep the default */
    }
  }, []);
  const changeLayoutMode = useCallback((mode: "tiles" | "rows") => {
    setLayoutMode(mode);
    try {
      window.localStorage.setItem(LAYOUT_STORAGE_KEY, mode);
    } catch {
      /* storage unavailable: the choice lasts for this visit */
    }
  }, []);

  const relatedPrefillDone = useRef(false);
  /** Relation whose "create new" form is open in the side drawer. */
  const [createTarget, setCreateTarget] = useState<{
    field: OntologyField;
    relatedClass: OntologyClass;
    query: string;
  } | null>(null);

  const goToQuestion = useCallback(
    (index: number) => {
      setQuestionIndex(index);
      const q = questionFields[index];
      if (embeddedCreateOnly || !hasSections || !pathname || !q) return;
      if (searchParams.get("step") === q.sectionKey) return;
      const p = new URLSearchParams(searchParams.toString());
      p.set("step", q.sectionKey);
      router.replace(`${pathname}?${p.toString()}`, { scroll: false });
    },
    [questionFields, embeddedCreateOnly, hasSections, pathname, searchParams, router]
  );

  // A `?step=` that changed from outside (a deep link, back/forward) moves to
  // the first question of that section, unless we are already inside it.
  useEffect(() => {
    if (embeddedCreateOnly || !hasSections) return;
    const sectionKey = sections[currentSectionIndex]?.key;
    const lastSectionKey = sections[sections.length - 1]?.key;
    setQuestionIndex((prev) => {
      const prevSection =
        prev >= questionFields.length
          ? lastSectionKey
          : questionFields[prev]?.sectionKey;
      if (prevSection === sectionKey) return prev;
      const first = questionFields.findIndex((q) => q.sectionKey === sectionKey);
      return first >= 0 ? first : prev;
    });
  }, [embeddedCreateOnly, hasSections, currentSectionIndex, sections, questionFields]);

  useEffect(() => {
    draftAppliedForKey.current = null;
  }, [ontologyClass.key, isEditMode, recordId]);

  useEffect(() => {
    if (isEditMode) return;
    if (draftAppliedForKey.current === draftStorageKey) {
      setDraftHydrated(true);
      return;
    }
    setDraftHydrated(false);
    draftAppliedForKey.current = draftStorageKey;
    let cancelled = false;
    void (async () => {
      try {
        const draft = await loadOntologyFormDraft(draftStorageKey);
        if (cancelled) return;
        if (draft?.formData && typeof draft.formData === "object") {
          const keys = Object.keys(draft.formData as object);
          if (keys.length > 0) {
            // The draft loads asynchronously: keep anything typed before it
            // arrived instead of replacing it with the older saved copy.
            setFormData((prev) => {
              const typed = Object.fromEntries(
                Object.entries(prev).filter(
                  ([, v]) =>
                    v !== undefined &&
                    v !== null &&
                    v !== "" &&
                    !(Array.isArray(v) && v.length === 0)
                )
              );
              return { ...(draft.formData as Record<string, any>), ...typed };
            });
            toast.info("Restored your draft from this browser.", {
              id: `ontology-draft-${draftStorageKey}`,
            });
          }
        }
      } finally {
        if (!cancelled) setDraftHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [draftStorageKey, isEditMode]);

  useEffect(() => {
    if (isEditMode) {
      setDraftHydrated(true);
    }
  }, [isEditMode, draftStorageKey]);

  /** When the most-recent draft autosave landed; null until the first save fires. */
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);

  useEffect(() => {
    // Until the saved draft has been read, an autosave would replace it with an empty one.
    if (isEditMode || !draftHydrated) return;
    const handle = window.setTimeout(() => {
      void saveOntologyFormDraft(draftStorageKey, {
        formData: formData as Record<string, unknown>,
        schemaVersion: schemaVersion ?? registry.schema_version ?? null,
        savedAt: new Date().toISOString(),
      }).then(() => setDraftSavedAt(Date.now()));
    }, 700);
    return () => window.clearTimeout(handle);
  }, [
    formData,
    draftStorageKey,
    draftHydrated,
    isEditMode,
    draftHydrated,
    schemaVersion,
    registry.schema_version,
  ]);

  /** Human-friendly "saved Xs ago" string, refreshed once a minute. */
  const [now, setNow] = useState<number>(() => Date.now());
  useEffect(() => {
    if (!draftSavedAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [draftSavedAt]);
  const draftSavedLabel = useMemo(() => {
    if (!draftSavedAt) return null;
    const seconds = Math.max(0, Math.round((now - draftSavedAt) / 1000));
    if (seconds < 5) return "Draft saved · just now";
    if (seconds < 60) return `Draft saved · ${seconds}s ago`;
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `Draft saved · ${minutes}m ago`;
    return "Draft saved";
  }, [draftSavedAt, now]);

  const isFieldFilled = useCallback(
    (field: OntologyField) => {
      const val = formData[field.key];
      if (val === undefined || val === null || val === "") return false;
      if (Array.isArray(val) && val.length === 0) return false;
      if (field.type === "multiselect") {
        return Array.isArray(val) && val.length > 0;
      }
      if (field.type === "relation" && field.multivalued) {
        // A relation with no record type to pick from keeps the names as typed text.
        if (typeof val === "string") return val.trim() !== "";
        return Array.isArray(val) && val.length > 0;
      }
      if (field.type === "relation" && !field.multivalued) {
        if (val && typeof val === "object" && "id" in (val as object)) {
          return true;
        }
        return typeof val === "string" && val.trim() !== "";
      }
      if (
        (field.type === "coordinates" || field.type === "geo_point") &&
        val &&
        typeof val === "object"
      ) {
        const o = val as { lat?: unknown; lng?: unknown };
        const lat = String(o.lat ?? "").trim();
        const lng = String(o.lng ?? "").trim();
        return Boolean(lat && lng);
      }
      if (field.type === "geo_point" && typeof val === "string") {
        return val.trim().length > 0;
      }
      return true;
    },
    [formData]
  );

  const sectionProgress = useMemo(() => {
    const progress: Record<
      string,
      { filled: number; total: number; requiredOk: boolean }
    > = {};
    for (const section of sections) {
      const fields = fieldsBySection[section.key] || [];
      const filled = fields.filter(isFieldFilled).length;
      const requiredFields = fields.filter((f) => f.required);
      const requiredOk = requiredFields.every(isFieldFilled);
      progress[section.key] = { filled, total: fields.length, requiredOk };
    }
    return progress;
  }, [sections, fieldsBySection, isFieldFilled]);

  const totalProgress = useMemo(() => {
    const all = Object.values(sectionProgress);
    return {
      filled: all.reduce((s, p) => s + p.filled, 0),
      total: all.reduce((s, p) => s + p.total, 0),
    };
  }, [sectionProgress]);

  const updateField = useCallback((key: string, value: any) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
    setTouchedFields((prev) => new Set(prev).add(key));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const mergeValues = useCallback(
    (patch: Record<string, any>, opts?: { onlyIfEmpty?: boolean }) => {
      const onlyIfEmpty = opts?.onlyIfEmpty !== false;
      setFormData((prev) => {
        const next = { ...prev };
        for (const [k, v] of Object.entries(patch)) {
          if (onlyIfEmpty) {
            const cur = (next as any)[k];
            const empty =
              cur === undefined ||
              cur === null ||
              (typeof cur === "string" && cur.trim() === "");
            if (!empty) continue;
          }
          (next as any)[k] = v;
        }
        return next;
      });
    },
    []
  );

  const getFullFormRelationHref = useCallback(
    (field: OntologyField) => {
      if (embeddedCreateOnly || !pathname || !field.relationRegistryKey) return null;
      const route = getContributePathForRegistryKey(
        registry,
        field.relationRegistryKey
      );
      if (!route) return null;
      const cleaned = stripContributeFlowKeys(
        new URLSearchParams(searchParams.toString())
      );
      cleaned.set("pickField", field.key);
      const qs = cleaned.toString();
      const target = qs ? `${pathname}?${qs}` : pathname;
      const enc = encodeResumeTarget(target);
      if (!enc) return null;
      return `${route}?resume=${enc}`;
    },
    [embeddedCreateOnly, pathname, registry, searchParams]
  );

  useEffect(() => {
    if (!isEditMode && !draftHydrated) return;
    if (isEditMode && editLoad === "loading") return;

    if (embeddedCreateOnly) return;
    const pickField = searchParams.get("pickField")?.trim();
    const pickedOntology = searchParams.get("pickedOntology")?.trim();
    const pickedId = searchParams.get("pickedId")?.trim();
    if (!pickField || !pickedOntology || !pickedId || !pathname) return;

    const relField = ontologyClass.fields.find((f) => f.key === pickField);
    if (
      !relField ||
      relField.type !== "relation" ||
      relField.relationRegistryKey !== pickedOntology
    ) {
      const next = stripResumePickKeys(
        new URLSearchParams(searchParams.toString())
      );
      const q = next.toString();
      router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const ep = relField.relationEndpoint;
        if (!ep) throw new Error("missing endpoint");
        const token = (session as { accessToken?: string } | null)?.accessToken;
        const detailUrl = `${baseUrl}${ep}${encodeURIComponent(pickedId)}/`;
        const data = await apiFetchJson<Record<string, unknown>>(detailUrl, {
          headers: {
            Accept: "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        });
        if (cancelled) return;
        const rawName =
          (typeof data.name === "string" && data.name.trim()) ||
          (typeof data.title === "string" && data.title.trim()) ||
          "";
        const name = rawName || `Record ${pickedId}`;
        const entry = { id: pickedId, name };

        if (relField.multivalued) {
          setFormData((prev) => {
            const cur = prev[pickField];
            const items: SearchResult[] = Array.isArray(cur)
              ? [...(cur as SearchResult[])]
              : [];
            if (!items.some((x) => String(x.id) === String(pickedId))) {
              items.push(entry);
            }
            return { ...prev, [pickField]: items };
          });
        } else {
          mergeValues({ [pickField]: entry } as Record<string, any>, {
            onlyIfEmpty: false,
          });
        }

        toast.success(`Linked ${relField.label}: ${name}`);
        const next = stripResumePickKeys(
          new URLSearchParams(searchParams.toString())
        );
        const q = next.toString();
        router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
      } catch {
        if (cancelled) return;
        toast.error("Could not load the created record to link.");
        const next = stripResumePickKeys(
          new URLSearchParams(searchParams.toString())
        );
        const q = next.toString();
        router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    baseUrl,
    draftHydrated,
    editLoad,
    embeddedCreateOnly,
    isEditMode,
    mergeValues,
    ontologyClass,
    pathname,
    router,
    searchParams,
    session,
  ]);

  const onFieldSuggest = useCallback(
    async (field: OntologyField) => {
      const token = (session as { accessToken?: string } | null)?.accessToken;
      if (!token) {
        toast.error("Sign in to use field assist.");
        return;
      }
      setSuggestKey(field.key);
      try {
        const url = `${baseUrl}/api/v1/cidoc/assist/suggest-field/`;
        const data = await apiFetchJson<{
          suggestion?: string;
          confidence?: number;
        }>(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            ontology_class: ontologyClass.key,
            field_key: field.key,
            partial_payload: formData,
          }),
        });
        const s = data.suggestion;
        if (s === undefined || s === null || String(s).trim() === "") {
          toast.message("No suggestion returned.");
          return;
        }
        updateField(field.key, s);
        if (typeof data.confidence === "number") {
          setOcrFieldConfidence((p) => ({ ...p, [field.key]: data.confidence! }));
        }
        toast.success("Suggestion applied.");
      } catch (e: unknown) {
        toast.error(getApiErrorMessage(e, "Assist failed."));
      } finally {
        setSuggestKey(null);
      }
    },
    [baseUrl, formData, ontologyClass.key, session, updateField]
  );

  const ocrApplyFromUpload = useCallback(
    (
      suggestions: Record<string, OcrFieldSuggestion>,
      meta?: { uploadedDocumentId?: string | null }
    ) => {
      const patch: Record<string, unknown> = {};
      const conf: Record<string, number> = {};
      for (const [k, s] of Object.entries(suggestions)) {
        if (!k || !s) continue;
        patch[k] = s.value;
        conf[k] = s.confidence;
      }
      mergeValues(patch as Record<string, any>, { onlyIfEmpty: true });
      setOcrFieldConfidence((prev) => ({ ...prev, ...conf }));
      if (meta?.uploadedDocumentId) {
        setLastOcrDocumentId(meta.uploadedDocumentId);
      }
      const n = Object.keys(patch).length;
      if (n === 0) {
        toast.message("No suggestions to merge.");
      } else {
        toast.success(`Merged up to ${n} OCR field hints (empty fields only).`);
      }
    },
    [mergeValues]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (searchParams.get("ingestionHandoff") !== "1") return;
    if (ingestionHandoffAppliedRef.current) return;
    ingestionHandoffAppliedRef.current = true;
    try {
      const raw = sessionStorage.getItem(INGESTION_HANDOFF_STORAGE_KEY);
      if (!raw) {
        ingestionHandoffAppliedRef.current = false;
        return;
      }
      const parsed = JSON.parse(raw) as IngestionHandoffPayload;
      if (parsed.ontologyClassKey !== ontologyClass.key) {
        ingestionHandoffAppliedRef.current = false;
        return;
      }
      ocrApplyFromUpload(parsed.suggestions as Record<string, OcrFieldSuggestion>, {
        uploadedDocumentId: parsed.uploadedDocumentId,
      });
      sessionStorage.removeItem(INGESTION_HANDOFF_STORAGE_KEY);
      const p = new URLSearchParams(searchParams.toString());
      p.delete("ingestionHandoff");
      const qs = p.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    } catch {
      ingestionHandoffAppliedRef.current = false;
    }
  }, [ontologyClass.key, pathname, router, searchParams, ocrApplyFromUpload]);

  useEffect(() => {
    if (!ocrUploadedDocumentId || isEditMode) return;
    const storageKey = `hg-project-ocr-apply-${ocrUploadedDocumentId}`;
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (!raw) return;
      const picked = JSON.parse(raw) as Record<string, OcrFieldSuggestion>;
      if (picked && typeof picked === "object" && Object.keys(picked).length > 0) {
        ocrApplyFromUpload(picked, { uploadedDocumentId: ocrUploadedDocumentId });
        sessionStorage.removeItem(storageKey);
      }
    } catch {
      /* ignore */
    }
  }, [ocrUploadedDocumentId, isEditMode, ocrApplyFromUpload]);

  const getValues = useCallback(() => formData, [formData]);

  useEffect(() => {
    if (!onFormControl) return;
    onFormControl({ mergeValues, getValues });
  }, [onFormControl, mergeValues, getValues]);

  const performClearForm = useCallback(() => {
    if (isEditMode) {
      return;
    }
    void clearOntologyFormDraft(draftStorageKey);
    setFormData({});
    setTouchedFields(new Set());
    setSubmitAttempted(false);
    setFieldErrors({});
    if (hasSections && pathname) {
      const p = new URLSearchParams(searchParams.toString());
      p.set("step", sections[0].key);
      router.replace(`${pathname}?${p.toString()}`, { scroll: false });
    }
    toast.info("Form cleared");
    setClearConfirmOpen(false);
  }, [
    isEditMode,
    draftStorageKey,
    hasSections,
    pathname,
    router,
    searchParams,
    sections,
  ]);

  const focusFirstErroredField = useCallback(
    (erroredKeys: string[]) => {
      if (erroredKeys.length === 0) return;
      const first = erroredKeys[0];
      // One question shows at a time: move to the one that needs attention.
      const target = questionFields.findIndex((q) => q.field.key === first);
      if (target >= 0) goToQuestion(target);
      // Defer so the question's render (and its enter animation) commits before we focus.
      window.setTimeout(() => {
        const el = document.querySelector<HTMLElement>(
          `[data-field-key="${first}"]`
        );
        if (!el) return;
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        const focusable = el.querySelector<HTMLElement>(
          "input,textarea,select,[role='combobox'],[tabindex]:not([tabindex='-1'])"
        );
        focusable?.focus({ preventScroll: true });
      }, 280);
    },
    [questionFields, goToQuestion]
  );

  // `?intent=` from the public record page ("Add a date", "Add a source", ...):
  // once the record has loaded, jump to the field that intent is about.
  const contributeIntent = embeddedCreateOnly
    ? null
    : parseContributeIntent(searchParams.get("intent"));
  const intentTargetKey = useMemo(
    () =>
      contributeIntent
        ? intentFieldKey(contributeIntent, visibleSortedFields.map((f) => f.key))
        : null,
    [contributeIntent, visibleSortedFields]
  );
  const intentJumped = useRef(false);
  useEffect(() => {
    if (!intentTargetKey || intentJumped.current) return;
    if (isEditMode && editLoad !== "ok") return;
    intentJumped.current = true;
    focusFirstErroredField([intentTargetKey]);
  }, [intentTargetKey, isEditMode, editLoad, focusFirstErroredField]);

  const sectionLabelForField = useCallback(
    (fieldKey: string): string | null => {
      for (const section of sections) {
        if ((fieldsBySection[section.key] || []).some((f) => f.key === fieldKey)) {
          return section.label;
        }
      }
      return null;
    },
    [sections, fieldsBySection]
  );

  const validate = useCallback((): boolean => {
    const errors = validateRequiredFields(ontologyClass, formData);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      const keys = Object.keys(errors);
      const where = sectionLabelForField(keys[0]);
      const more = keys.length - 1;
      toast.error(
        more > 0
          ? `${keys.length} required field${keys.length === 1 ? "" : "s"} missing${where ? ` (starts in ${where})` : ""}.`
          : `Required field missing${where ? ` in ${where}` : ""}.`
      );
      focusFirstErroredField(keys);
      return false;
    }
    const schemaErrors = validatePayloadAgainstRegistrySchema(
      registry.registry_jsonschema,
      ontologyClass.key,
      formData as Record<string, unknown>
    );
    const schemaKeys = Object.keys(schemaErrors);
    if (schemaKeys.length > 0) {
      const { __non_field__, ...perField } = schemaErrors;
      setFieldErrors((prev) => ({ ...prev, ...perField }));
      const firstMsg =
        __non_field__ ||
        Object.values(perField)[0] ||
        "Validation failed.";
      toast.error(firstMsg);
      focusFirstErroredField(Object.keys(perField));
      return false;
    }
    setFieldErrors({});
    return true;
  }, [
    formData,
    ontologyClass,
    registry.registry_jsonschema,
    focusFirstErroredField,
    sectionLabelForField,
  ]);

  /** OK on one question: a required question must be answered before moving on. */
  const canAdvanceQuestion = useCallback(
    (key: string): boolean => {
      if (key === SOURCE_QUESTION_KEY) return true;
      const errs = validateRequiredFieldsForFieldKeys(
        ontologyClass,
        [key],
        formData as Record<string, unknown>
      );
      if (Object.keys(errs).length > 0) {
        setFieldErrors((prev) => ({ ...prev, ...errs }));
        setTouchedFields((prev) => new Set(prev).add(key));
        return false;
      }
      setFieldErrors((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      return true;
    },
    [ontologyClass, formData]
  );

  const sourceAnswer: SourceAnswer =
    (formData.__source as SourceAnswer | undefined) ?? EMPTY_SOURCE_ANSWER;
  const setSourceAnswer = (next: SourceAnswer) =>
    setFormData((prev) => ({ ...prev, __source: next }));
  // The cultural-entity wrapper endpoint has no source columns; CIDOC records do.
  const asksForSource = !ontologyClass.apiEndpoint.includes("cultural-entities");
  // Who may see it, who told it, photos: asked once, with a new record.
  const asksExtras = asksForSource && !isEditMode;
  const sourceReady = !asksForSource || sourceAnswerComplete(sourceAnswer);

  const openSubmitConfirm = () => {
    setSubmitAttempted(true);
    if (!validate()) return;
    if (!sourceReady) {
      toast.error("Say where this came from before submitting.", {
        description: "Name a source, or describe it and choose its kind, and say how sure you are.",
      });
      return;
    }
    const extrasProblem = asksExtras ? extras.problem() : null;
    if (extrasProblem) {
      toast.error(extrasProblem);
      return;
    }
    if (!isSignedIn) {
      toast.error("Please sign in to submit contributions.");
      return;
    }
    if (consent && !consent.accepted) {
      setTermsOpen(true);
      return;
    }
    setSubmitConfirmOpen(true);
  };

  const handleSubmit = async () => {
    setIsSubmitting(true);

    try {
      const token = (session as { accessToken?: string } | null)
        ?.accessToken;
      const payload = {
        ...buildOntologyFormPayload(ontologyClass.fields, formData),
        ...(asksForSource ? sourceAnswerPayload(sourceAnswer) : {}),
        ...(asksExtras ? extras.payload() : {}),
      };

      // The CulturalEntity endpoint ("entity" class) is not a flat CIDOC resource:
      // its serializer expects {name, description, category, form_data}, where
      // form_data is the revision snapshot. Wrap accordingly; CIDOC endpoints stay flat.
      const isCulturalEntityEndpoint =
        ontologyClass.apiEndpoint.includes("cultural-entities");
      const body = isCulturalEntityEndpoint
        ? { ...payload, form_data: payload }
        : payload;

      if (isEditMode && recordId) {
        const detailUrl = `${baseUrl}${ontologyClass.apiEndpoint}${encodeURIComponent(recordId)}/`;
        // For a published record the backend stages the edit as a revision for
        // re-review and returns the proposed payload — the live record (and the
        // knowledge graph) keep the accepted content until a reviewer approves.
        await apiFetchJson<Record<string, unknown>>(detailUrl, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(body),
        });
        const rawStatus = (recordMeta?.status ?? "").trim().toLowerCase();
        // CulturalEntity edits are applied in place by the backend (no staged
        // review), so the staged-review messaging only applies to CIDOC rows.
        const wasPublished =
          !isCulturalEntityEndpoint &&
          (rawStatus === "" ||
            rawStatus === "accepted" ||
            rawStatus === "merged" ||
            rawStatus === "published");
        const entryLabel =
          (formData.name as string) || (formData.title as string) || "Entry";
        setSubmitConfirmOpen(false);
        if (wasPublished) {
          toast.success(`"${entryLabel}" — edit submitted for review`, {
            description:
              "The published version stays live until a reviewer approves your changes. Track the review under My contributions.",
            duration: 7000,
            action: {
              label: "Track it",
              onClick: () => router.push("/contribute/my-contributions"),
            },
          });
        } else {
          toast.success(`"${entryLabel}" updated successfully!`, {
            duration: 4000,
          });
        }
        setTimeout(
          () =>
            router.push(
              `/knowledge/${ontologyClass.key}/view/${encodeURIComponent(recordId)}`
            ),
          1200
        );
        return;
      }

      const created = await apiFetchJson<Record<string, unknown>>(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });

      await clearOntologyFormDraft(draftStorageKey);

      const extrasNext = asksExtras
        ? await extras.afterCreate(String(created.cultural_entity_id ?? ""))
        : null;

      setSubmitConfirmOpen(false);
      if (extrasNext) {
        router.push(extrasNext);
        return;
      }
      toast.success(
        `"${(formData.name as string) || (formData.title as string) || "Entry"}" submitted`,
        {
          description:
            "Reviewers will check it before publication. Track status and notes under My contributions.",
          duration: 7000,
          action: {
            label: "Track it",
            onClick: () => router.push("/contribute/my-contributions"),
          },
        }
      );

      const createdId =
        (created as { entity_id?: string; id?: string })?.entity_id ?? created?.id;
      if (onContributionCreated && createdId != null) {
        const idStr = String(createdId).trim();
        if (idStr !== "") {
          const label =
            (typeof formData.name === "string" && formData.name.trim()) ||
            (typeof formData.title === "string" && formData.title.trim()) ||
            undefined;
          onContributionCreated({ id: idStr, label });
          return;
        }
      }

      const resumeRaw = resumeEncoded?.trim();
      const resumeDecoded =
        resumeRaw && resumeRaw.length > 0
          ? decodeResumeTarget(resumeRaw)
          : null;
      if (resumeDecoded && createdId != null) {
        const pickedId = String(createdId).trim();
        if (pickedId !== "") {
          const resumeDest = appendResumePickParams(resumeDecoded, {
            pickedOntology: ontologyClass.key,
            pickedId,
            ...(resumePickRole ? { pickedRole: resumePickRole } : {}),
          });
          setTimeout(() => router.replace(resumeDest), 1500);
          return;
        }
      }

      // No explicit destination and no resume flow: land on the receipt, a
      // lasting page for this submission, not the browse list. CIDOC endpoints
      // return the review wrapper's id as `cultural_entity_id`; the entity
      // endpoint returns it as `entity_id`.
      const wrapper = created as {
        cultural_entity_id?: string;
        entity_id?: string;
      } | null;
      const wrapperId = String(
        wrapper?.cultural_entity_id ?? wrapper?.entity_id ?? "",
      ).trim();
      if (!redirectTo && wrapperId !== "") {
        router.push(
          `/contribute/my-contributions/entity/${encodeURIComponent(wrapperId)}?submitted=1`,
        );
        return;
      }

      setTimeout(() => router.push(postSubmitPath), 1500);
    } catch (err) {
      // Put field-level validation errors from the server on the matching
      // inputs and close the confirmation, so the contributor sees what to
      // fix. Re-throwing here escaped the dialog as an unhandled rejection.
      const fieldKeys = new Set(ontologyClass.fields.map((f) => f.key));
      const serverFieldErrors: Record<string, string> = {};
      if (isApiError(err) && err.body && typeof err.body === "object") {
        for (const [key, value] of Object.entries(err.body as Record<string, unknown>)) {
          if (!fieldKeys.has(key)) continue;
          const message = Array.isArray(value) ? value.join(" ") : String(value);
          if (message.trim()) serverFieldErrors[key] = message;
        }
      }
      if (Object.keys(serverFieldErrors).length > 0) {
        setFieldErrors((prev) => ({ ...prev, ...serverFieldErrors }));
        setSubmitConfirmOpen(false);
      }
      toast.error(
        getApiErrorMessage(
          err,
          isEditMode
            ? "Could not save changes. Please try again."
            : "Could not submit this form. Please try again."
        )
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const entryDisplayName =
    (formData.name as string) ||
    (formData.title as string) ||
    "this entry";

  const shouldShowError = (field: OntologyField) => {
    if (fieldErrors[field.key]) return true;
    if (!field.required) return false;
    const val = formData[field.key];
    let isEmpty =
      val === undefined ||
      val === null ||
      val === "" ||
      (Array.isArray(val) && val.length === 0);
    if (
      (field.type === "coordinates" || field.type === "geo_point") &&
      val &&
      typeof val === "object"
    ) {
      isEmpty =
        !String((val as { lat?: unknown }).lat ?? "").trim() &&
        !String((val as { lng?: unknown }).lng ?? "").trim();
    }
    if (field.type === "geo_point" && typeof val === "string") {
      isEmpty = val.trim() === "";
    }
    if (field.type === "relation" && !field.multivalued) {
      if (val && typeof val === "object" && val !== null && "id" in val) {
        isEmpty = false;
      } else if (typeof val === "string" && val.trim() !== "") {
        isEmpty = false;
      } else {
        isEmpty = true;
      }
    }
    return isEmpty && (submitAttempted || touchedFields.has(field.key));
  };

  if (sortedFields.length === 0) {
    return (
      <div className="container mx-auto max-w-2xl space-y-6 px-4 py-12">
        <Alert className="border-warning/30 bg-warning-soft">
          <AlertCircle className="text-warning-on-soft" />
          <AlertTitle className="text-warning-on-soft">
            This form has no fields in the loaded schema
          </AlertTitle>
          <AlertDescription className="space-y-2 text-warning-on-soft">
            <p>
              The registry entry for{" "}
              <strong className="text-foreground">{ontologyClass.label}</strong> (
              <code className="rounded bg-muted px-1 font-mono text-xs text-foreground">
                {ontologyClass.key}
              </code>
              ) exists, but its field list is empty. That usually means the LinkML class has
              no induced slots mapped for the UI, or generation failed partway through.
            </p>
            <p className="text-sm">
              <strong className="text-foreground">What you can do:</strong> try refreshing
              the page or signing in so the latest schema loads. If it persists, report it—
              maintainers should verify{" "}
              <code className="rounded bg-background px-1 font-mono text-xs">ontology/HeritageGraph.yaml</code>{" "}
              and{" "}
              <code className="rounded bg-background px-1 font-mono text-xs">tools/ui-classmap.yaml</code>
              , then run <code className="rounded bg-background px-1 font-mono text-xs">make ontology</code>.
            </p>
          </AlertDescription>
        </Alert>
        <Button variant="outline" onClick={() => router.push("/contribute")}>
          Back to Contribute
        </Button>
      </div>
    );
  }

  if (isEditMode && editLoad === "loading") {
    return (
      <div className="container mx-auto max-w-2xl py-16 text-center">
        <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-primary border-r-transparent" />
        <p className="mt-4 text-muted-foreground">Loading current values…</p>
      </div>
    );
  }

  if (isEditMode && editLoad === "error" && loadError) {
    return (
      <div className="container mx-auto max-w-2xl space-y-4 px-4 py-12">
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>Could not open editor</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{loadError}</p>
            <p className="text-sm opacity-90">
              The form definition loaded, but the record could not be fetched. Common causes:
              the record was deleted, you do not have permission, the API is down, or your
              session expired. Try signing in again or open the list view and pick the item
              from there.
            </p>
          </AlertDescription>
        </Alert>
        <Button
          variant="outline"
          onClick={() => router.push(`/knowledge/${ontologyClass.key}`)}
        >
          Back to {ontologyClass.labelPlural}
        </Button>
      </div>
    );
  }

  const plainClassLabel = plainContributeClassLabel(
    ontologyClass.key,
    ontologyClass.label
  );
  const mainTitle = isEditMode
    ? `Update ${plainClassLabel}`
    : title || `Add ${plainClassLabel}`;
  const mainDescription = isEditMode
    ? "Change only what you need. If this record is already published, your update goes to reviewers first — the live version stays until they approve."
    : description ||
      `Fill in what you know. Empty fields are fine — reviewers will check before publishing.`;

  const intentNote = contributeIntent ? (
    <ContributeIntentNote
      intent={contributeIntent}
      targetFieldKey={intentTargetKey}
      onJump={(key) => focusFirstErroredField([key])}
    />
  ) : null;
  const intentTargetClass =
    "outline outline-1 outline-offset-8 outline-primary/60";

  const duplicateLabel = inferRootLabel(ontologyClass, formData);
  const duplicateAlert = !isEditMode ? (
    <DuplicateContributionAlert
      label={duplicateLabel}
      registryKey={ontologyClass.key}
      accessToken={accessToken}
    />
  ) : null;

  const submitConfirmDialogs = (
    <>
      <ContributorTermsDialog
        open={termsOpen}
        consent={consent}
        token={(session as { accessToken?: string } | null)?.accessToken}
        onOpenChange={setTermsOpen}
        onAccepted={(next) => {
          setConsent(next);
          setTermsOpen(false);
          setSubmitConfirmOpen(true);
        }}
      />
      <ConfirmActionDialog
        open={submitConfirmOpen}
        onOpenChange={setSubmitConfirmOpen}
        title={
          isEditMode
            ? "Save changes to this record?"
            : "Submit this contribution?"
        }
        description={
          isEditMode ? (
            <>
              Saving <span className="font-medium text-foreground">{entryDisplayName}</span> may send
              your changes for review. The published version stays live until a reviewer accepts the
              update. You can track progress under My contributions.
            </>
          ) : (
            <>
              You are about to submit{" "}
              <span className="font-medium text-foreground">{entryDisplayName}</span> as a new{" "}
              {plainClassLabel.toLowerCase()}. Reviewers will check it before it is published —
              you can follow status any time under My contributions.
            </>
          )
        }
        confirmLabel={isEditMode ? "Save changes" : "Submit"}
        onConfirm={handleSubmit}
        isPending={isSubmitting}
      />
      <ConfirmActionDialog
        open={clearConfirmOpen}
        onOpenChange={setClearConfirmOpen}
        title="Clear all fields?"
        description="All entered data on this form will be removed. This cannot be undone."
        confirmLabel="Clear form"
        confirmVariant="destructive"
        onConfirm={async () => {
          performClearForm();
        }}
      />
    </>
  );

  const previewProgressPercent =
    totalProgress.total > 0
      ? (totalProgress.filled / totalProgress.total) * 100
      : 0;
  const contributorDisplayName =
    (session?.user?.name as string | undefined) ||
    (session?.user?.email as string | undefined) ||
    null;
  const previewCard = (
    <OntologyFormPreviewCard
      ontologyClass={ontologyClass}
      formData={formData}
      contributorName={contributorDisplayName}
      progressPercent={previewProgressPercent}
      fields={questionFields.map((q) => q.field)}
      onFieldClick={(key) => focusFirstErroredField([key])}
    />
  );

  const submitButtonContent = !isSignedIn ? (
    "Sign In to Submit"
  ) : isSubmitting ? (
    <span className="flex items-center gap-2">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
      {isEditMode ? "Saving…" : "Submitting…"}
    </span>
  ) : isEditMode ? (
    "Save changes"
  ) : (
    "Submit contribution"
  );

  const openRelatedCreate = (field: OntologyField, query: string) => {
    const relatedClass = resolveRelatedOntologyClass(field);
    if (!relatedClass) return;
    relatedPrefillDone.current = false;
    setCreateTarget({ field, relatedClass, query });
  };

  /** The drawer's form was submitted: link the new record to the field it was opened from. */
  const handleRelatedCreated = ({ id, label }: { id: string; label?: string }) => {
    if (!createTarget) return;
    const { field } = createTarget;
    const entity: SearchResult = {
      id: /^\d+$/.test(id) ? Number(id) : id,
      name: label || `Record ${id}`,
    };
    if (field.multivalued) {
      const current = Array.isArray(formData[field.key])
        ? (formData[field.key] as SearchResult[])
        : [];
      if (!current.some((x) => String(x.id) === String(entity.id))) {
        updateField(field.key, [...current, { id: entity.id, name: entity.name }]);
      }
    } else {
      updateField(field.key, { id: entity.id, name: entity.name });
    }
    setCreateTarget(null);
  };

  const renderField = (field: OntologyField, presentation: "default" | "question") => (
    <div
      key={field.key}
      data-field-key={field.key}
      className={cn("scroll-mt-24", field.key === intentTargetKey && intentTargetClass)}
    >
      <FieldRenderer
        field={field}
        value={formData[field.key]}
        onChange={updateField}
        disabled={!isSignedIn}
        hasError={shouldShowError(field)}
        errorMessage={fieldErrors[field.key]}
        onAssistClick={
          assistEnabled ? () => void onFieldSuggest(field) : undefined
        }
        assistPending={suggestKey === field.key}
        assistConfidence={ocrFieldConfidence[field.key]}
        showOntologyHint={showExpertFields}
        getRelatedOntologyClass={resolveRelatedOntologyClass}
        getFullFormRelationHref={getFullFormRelationHref}
        apiBaseUrl={baseUrl}
        presentation={presentation}
        onCreateRelated={embeddedCreateOnly ? undefined : openRelatedCreate}
      />
      {canTranslate(field) ? (
        <FieldLanguageChips
          fieldLabel={field.label}
          recordLanguage={formData.content_language ?? ""}
          values={languageValues(field)}
          onChange={(next) => setLanguageValues(field, next)}
          multiline={field.type === "textarea"}
          disabled={!isSignedIn}
        />
      ) : null}
      {/* Applies to the whole record, so it is asked once, under the first question. */}
      {field.key === questionFields[0]?.field.key && sortedFields.some(canTranslate) ? (
        <div className="mt-4">
          <RecordLanguageField
            value={formData.content_language ?? ""}
            onChange={(next) => updateField("content_language", next)}
            disabled={!isSignedIn}
          />
        </div>
      ) : null}
    </div>
  );

  const sourcePrompt = (
    <div className="space-y-4">
      <SourcePrompt
        value={sourceAnswer}
        onChange={setSourceAnswer}
        disabled={!isSignedIn}
      />
      <BookCitationHelper
        value={sourceAnswer}
        onChange={setSourceAnswer}
        disabled={!isSignedIn}
      />
    </div>
  );

  const clearButton = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => setClearConfirmOpen(true)}
      disabled={!isSignedIn || isEditMode}
      title={isEditMode ? "Clear is disabled while editing" : undefined}
    >
      Clear
    </Button>
  );

  const flowQuestions: FlowQuestion[] = [
    ...questionFields.map(({ field, sectionLabel }) => ({
      key: field.key,
      sectionLabel,
      required: Boolean(field.required),
      answered: isFieldFilled(field),
      multiline: field.type === "textarea",
      content: renderField(field, "question"),
    })),
    ...(asksForSource
      ? [
          {
            key: SOURCE_QUESTION_KEY,
            sectionLabel: tFlow("sourceSection"),
            answered: sourceReady,
            content: sourcePrompt,
          },
        ]
      : []),
    ...(asksExtras
      ? [
          {
            key: "contributor-extras",
            sectionLabel: extras.sectionLabel,
            answered: true,
            content: extras.panel,
          },
        ]
      : []),
  ];

  // Rows mode: consecutive questions grouped under their section heading.
  const rowSections: Array<{ key: string; label: string; fields: OntologyField[] }> = [];
  for (const q of questionFields) {
    const last = rowSections[rowSections.length - 1];
    if (last && last.key === q.sectionKey) last.fields.push(q.field);
    else rowSections.push({ key: q.sectionKey, label: q.sectionLabel, fields: [q.field] });
  }

  const rowsForm = (
    <div className="border border-border bg-card">
      <div className="space-y-8 px-5 py-6 md:px-8">
        {rowSections.map((section) => (
          <section key={section.key} className="space-y-5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-primary">
              {section.label}
            </h2>
            {section.fields.map((field) => renderField(field, "default"))}
          </section>
        ))}
        {asksForSource ? (
          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-primary">
              {tFlow("sourceSection")}
            </h2>
            {sourcePrompt}
          </section>
        ) : null}
        {asksExtras ? extras.panel : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3">
        {clearButton}
        <Button
          type="button"
          onClick={openSubmitConfirm}
          disabled={isSubmitting || !isSignedIn}
          className="min-w-28"
        >
          {submitButtonContent}
        </Button>
      </div>
    </div>
  );

  const layoutToggle = (
    <div className="flex items-center justify-end gap-2">
      <span className="text-xs text-muted-foreground">{tFlow("layoutLabel")}</span>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={layoutMode}
        onValueChange={(v) => {
          if (v === "tiles" || v === "rows") changeLayoutMode(v);
        }}
        aria-label={tFlow("layoutLabel")}
      >
        <ToggleGroupItem value="tiles" className="px-3 text-xs">
          {tFlow("layoutTiles")}
        </ToggleGroupItem>
        <ToggleGroupItem value="rows" className="px-3 text-xs">
          {tFlow("layoutRows")}
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  );

  const questionFlow =
    flowQuestions.length > 0 ? (
      <div className="space-y-2">
        {!isSignedIn ? (
          <p className="text-sm text-muted-foreground">
            Please sign in to submit contributions.
          </p>
        ) : null}
        {layoutToggle}
        {layoutMode === "rows" ? (
          rowsForm
        ) : (
          <QuestionFlow
            questions={flowQuestions}
            index={questionIndex}
            onIndexChange={goToQuestion}
            canAdvance={canAdvanceQuestion}
            onSubmit={openSubmitConfirm}
            submitLabel={submitButtonContent}
            submitDisabled={isSubmitting || !isSignedIn}
            footerStart={clearButton}
          />
        )}
      </div>
    ) : (
      <p className="border border-border px-4 py-6 text-center text-sm text-muted-foreground">
        No fields are available for this form right now. Try refreshing the page.
      </p>
    );

  const relatedDrawer = createTarget ? (
    <RelatedCreateSheet
      open
      onOpenChange={(open) => {
        if (!open) setCreateTarget(null);
      }}
      relatedLabel={plainContributeClassLabel(
        createTarget.relatedClass.key,
        createTarget.relatedClass.label
      ).toLowerCase()}
      hostLabel={plainClassLabel.toLowerCase()}
    >
      <OntologyForm
        key={`${createTarget.field.key}:${createTarget.relatedClass.key}`}
        ontologyClass={createTarget.relatedClass}
        embeddedCreateOnly
        onFormControl={(api) => {
          // Carry over what was typed in the search box, once per opening.
          if (relatedPrefillDone.current) return;
          relatedPrefillDone.current = true;
          const typed = createTarget.query.trim();
          if (typed) api.mergeValues({ name: typed }, { onlyIfEmpty: true });
        }}
        onContributionCreated={handleRelatedCreated}
      />
    </RelatedCreateSheet>
  ) : null;

  const draftSavedBadge =
    !isEditMode && draftSavedLabel ? (
      <span
        className="inline-flex items-center gap-1.5 bg-success/10 px-2.5 py-1 text-xs font-medium text-success"
        title="Drafts are saved in this browser. Nothing is shared until you submit."
      >
        <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden />
        {draftSavedLabel}
      </span>
    ) : null;

  // Inside a drawer or dialog the host supplies the heading, and there is no
  // room (or need) for the preview column or a "Back to contribute" link.
  const header = embeddedCreateOnly ? (
    draftSavedBadge ? <div className="flex justify-end">{draftSavedBadge}</div> : null
  ) : (
    <div>
      <button
        onClick={() => router.push("/contribute")}
        className="text-sm text-muted-foreground hover:text-foreground transition-colors mb-4 inline-flex items-center gap-1"
      >
        ← Back to contribute
      </button>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h1 className="text-2xl font-bold">{mainTitle}</h1>
        {draftSavedBadge}
      </div>
      <p className="text-muted-foreground text-sm mt-1">{mainDescription}</p>
      {hasSections ? <OntologyVersionNote className="mt-2" /> : null}
    </div>
  );

  return (
    <div
      className={cn(
        embeddedCreateOnly ? "w-full" : "container max-w-6xl mx-auto px-4 lg:px-6"
      )}
    >
      {submitConfirmDialogs}
      {relatedDrawer}
      <div
        className={cn(
          "grid grid-cols-1 gap-6",
          !embeddedCreateOnly && "lg:grid-cols-[minmax(0,1fr)_320px]"
        )}
      >
        {/* ── Form column ──────────────────────────────────────────────── */}
        <div className={cn("min-w-0", hasSections ? "space-y-5" : "space-y-6")}>
          {header}

          {duplicateAlert}
          {intentNote}

          {!embeddedCreateOnly ? (
            // Mobile preview: sits at the top of the form, collapsible.
            <details className="border border-primary/30 bg-primary/10 px-3 py-2 lg:hidden">
              <summary className="cursor-pointer text-xs font-semibold text-primary dark:text-primary">
                See live preview
              </summary>
              <div className="pt-3">{previewCard}</div>
            </details>
          ) : null}

          <CompletenessMeter ontologyClass={ontologyClass} values={formData} />

          {formGraphPanel}

          {ocrCulturalEntityId ? (
            <HeritageDocumentUpload
              culturalEntityId={ocrCulturalEntityId}
              onApply={ocrApplyFromUpload}
              className="max-w-2xl"
            />
          ) : null}
          {ocrCulturalEntityId && lastOcrDocumentId && showExpertFields ? (
            <details className="max-w-2xl border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              <summary className="cursor-pointer font-medium text-foreground">
                Document used for suggestions (expert)
              </summary>
              <p className="mt-2 break-all font-mono">{lastOcrDocumentId}</p>
              <p className="mt-1">
                Suggestions above are linked to this document for reviewer traceability.
              </p>
            </details>
          ) : null}

          {questionFlow}
        </div>
        {/* ── Desktop preview column ────────────────────────────────── */}
        {!embeddedCreateOnly ? (
          <aside className="hidden lg:block">
            <div className="lg:sticky lg:top-6">{previewCard}</div>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
