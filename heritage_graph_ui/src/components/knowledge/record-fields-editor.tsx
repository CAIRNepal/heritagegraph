"use client";

import { useTranslations } from "next-intl";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ProposalField, ProposalValues } from "@/lib/knowledge/record-proposal";

interface RecordFieldsEditorProps {
  idPrefix: string;
  fields: ProposalField[];
  values: ProposalValues;
  /** Keys that differ from the original; each is marked as changed. */
  changed: ProposalValues;
  onChange: (key: string, value: string) => void;
  disabled?: boolean;
}

/** The plain fields of a record, prefilled, with every change marked in words. */
export function RecordFieldsEditor({
  idPrefix,
  fields,
  values,
  changed,
  onChange,
  disabled,
}: RecordFieldsEditorProps) {
  const t = useTranslations("recordActions.editor");
  return (
    <div className="space-y-4">
      {fields.map((field) => {
        const id = `${idPrefix}-${field.key}`;
        const value = values[field.key] ?? "";
        const common = { id, disabled, "aria-describedby": field.help ? `${id}-help` : undefined };
        return (
          <div key={field.key} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <Label htmlFor={id} className="text-sm font-medium">
                {field.label}
              </Label>
              {field.key in changed ? (
                <span className="text-xs font-medium text-primary">{t("changed")}</span>
              ) : null}
            </div>
            {field.options ? (
              <Select value={value} onValueChange={(v) => onChange(field.key, v)} disabled={disabled}>
                <SelectTrigger {...common} className="w-full">
                  <SelectValue placeholder={t("choose")} />
                </SelectTrigger>
                <SelectContent>
                  {field.options.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : field.multiline ? (
              <Textarea
                {...common}
                value={value}
                rows={3}
                onChange={(e) => onChange(field.key, e.target.value)}
              />
            ) : (
              <Input {...common} value={value} onChange={(e) => onChange(field.key, e.target.value)} />
            )}
            {field.help ? (
              <p id={`${id}-help`} className="text-xs text-muted-foreground">
                {field.help}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
