"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";

import { HgIcon } from "@/components/hg-icon";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { contentLanguages, contentLangProps, languageInfo } from "@/lib/languages";
import { cn } from "@/lib/utils";

/**
 * Which language the text of this record is written in (ADR 0003). Blank means
 * the platform default, which is English. A right-to-left language such as
 * Ottoman Turkish is stored the same way; only how it is shown changes.
 */
export function RecordLanguageField({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("contributeLanguage");
  const id = useId();
  return (
    <div className="space-y-1.5 border border-border bg-surface-low p-3">
      <Label htmlFor={id} className="flex items-center gap-2">
        <HgIcon name="language" size={16} />
        {t("recordLanguage")}
      </Label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full border border-input bg-background px-3 text-sm"
      >
        <option value="">{t("recordLanguageDefault")}</option>
        {contentLanguages().map((l) => (
          <option key={l.code} value={l.code}>
            {l.name} ({l.native})
          </option>
        ))}
      </select>
      <p className="text-xs text-muted-foreground">{t("recordLanguageHelp")}</p>
    </div>
  );
}

/**
 * Chips for the other languages a field can be given in. A chip with text is
 * filled; clicking a chip opens that language's editor, written with the
 * language's own `lang` and `dir` so right-to-left text types the right way.
 * Nothing entered here is published as a machine translation: these are the
 * contributor's own words and go through review with the rest of the record.
 */
export function FieldLanguageChips({
  fieldLabel,
  recordLanguage,
  values,
  onChange,
  multiline,
  disabled,
}: {
  fieldLabel: string;
  /** The language the record's own text is in; offered languages exclude it. */
  recordLanguage: string;
  values: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  multiline: boolean;
  disabled?: boolean;
}) {
  const t = useTranslations("contributeLanguage");
  const own = recordLanguage || "en";
  const offered = contentLanguages().filter((l) => l.code !== own);
  const open = Object.keys(values);

  const toggle = (code: string) => {
    if (code in values) {
      if (values[code].trim() && !window.confirm(t("removeConfirm", { language: languageInfo(code).name }))) return;
      const { [code]: _gone, ...rest } = values;
      onChange(rest);
    } else {
      onChange({ ...values, [code]: "" });
    }
  };

  return (
    <div className="mt-2 space-y-2" role="group" aria-label={t("chipsLabel", { field: fieldLabel })}>
      <ul className="flex flex-wrap items-center gap-1.5">
        <li className="mr-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <HgIcon name="language" size={14} />
          {t("alsoIn")}
        </li>
        {offered.map((l) => {
          const active = l.code in values;
          const filled = active && values[l.code].trim().length > 0;
          return (
            <li key={l.code}>
              <button
                type="button"
                disabled={disabled}
                aria-pressed={active}
                title={l.name}
                onClick={() => toggle(l.code)}
                className={cn(
                  "h-7 border px-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                  active ? "border-foreground bg-foreground text-background" : "border-border hover:border-foreground",
                  filled && "font-medium",
                )}
              >
                <span lang={l.code} dir={l.dir}>
                  {l.native}
                </span>
                {filled ? <span className="sr-only"> ({t("filled")})</span> : null}
              </button>
            </li>
          );
        })}
      </ul>
      {open.map((code) => {
        const info = languageInfo(code);
        const inputProps = {
          ...contentLangProps(code),
          value: values[code] ?? "",
          disabled,
          "aria-label": t("fieldIn", { field: fieldLabel, language: info.name }),
          placeholder: t("placeholder", { language: info.name }),
          onChange: (
            e: React.ChangeEvent<HTMLTextAreaElement> | React.ChangeEvent<HTMLInputElement>,
          ) => onChange({ ...values, [code]: e.target.value }),
        };
        return (
          <div key={code} className="space-y-1">
            <span className="label-caps text-muted-foreground">{info.name}</span>
            {multiline ? <Textarea rows={3} {...inputProps} /> : <Input {...inputProps} />}
          </div>
        );
      })}
    </div>
  );
}
