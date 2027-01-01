"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";

import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BS_MONTHS_EN } from "@/lib/bikram-sambat";
import { cn } from "@/lib/utils";

import { tap } from "./common";
import { convertBsDate, parseRoughDate } from "./dates";

interface DateFieldProps {
  /** Receives the EDTF value, only after the contributor confirms it. */
  onChange: (value: string) => void;
  disabled?: boolean;
}

const field = cn(tap, "text-base sm:text-sm");
const selectClass = cn(field, "w-full border border-input bg-background px-2");

function Result({ value, children, onUse, disabled }: {
  value: string;
  children: React.ReactNode;
  onUse: () => void;
  disabled?: boolean;
}) {
  const t = useTranslations("contributeAids.dates");
  const [used, setUsed] = useState("");
  return (
    <div className="space-y-2 border border-primary/40 bg-primary/5 p-3" aria-live="polite">
      <div className="text-sm leading-relaxed">{children}</div>
      <p className="font-mono text-sm">{value}</p>
      <Button
        type="button"
        className={tap}
        disabled={disabled}
        onClick={() => {
          onUse();
          setUsed(value);
        }}
      >
        {used === value ? t("used") : t("use")}
      </Button>
    </div>
  );
}

/** A Bikram Sambat date as written, with its AD equivalent. */
export function BsDateField({ onChange, disabled }: DateFieldProps) {
  const t = useTranslations("contributeAids.dates");
  const id = useId();
  const [year, setYear] = useState("");
  const [month, setMonth] = useState("0");
  const [day, setDay] = useState("");
  const result = year.length >= 3 ? convertBsDate(Number(year), Number(month), day ? Number(day) : 0) : null;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[1fr_1.4fr_1fr] gap-2">
        <div className="space-y-1">
          <Label htmlFor={`${id}y`}>{t("bsYear")}</Label>
          <Input id={`${id}y`} inputMode="numeric" className={field} value={year} disabled={disabled}
            onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}m`}>{t("bsMonth")}</Label>
          <select id={`${id}m`} className={selectClass} value={month} disabled={disabled}
            onChange={(e) => {
              setMonth(e.target.value);
              if (e.target.value === "0") setDay("");
            }}>
            <option value="0">{t("unknown")}</option>
            {BS_MONTHS_EN.map((name, i) => (
              <option key={name} value={i + 1}>{name}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}d`}>{t("bsDay")}</Label>
          <Input id={`${id}d`} inputMode="numeric" className={field} value={day} disabled={disabled || month === "0"}
            onChange={(e) => setDay(e.target.value.replace(/\D/g, "").slice(0, 2))} />
        </div>
      </div>
      {result ? (
        <Result value={result.edtf} disabled={disabled} onUse={() => onChange(result.edtf)}>
          <p>{t("bsReading", { written: result.written })}</p>
          <p className="text-muted-foreground">
            {t(`precision.${result.precision}`)}
            {result.monthIgnored ? ` ${t("monthIgnored")}` : ""}
          </p>
        </Result>
      ) : year.length >= 3 ? (
        <p className="text-sm text-destructive" role="alert">{t("bsInvalid")}</p>
      ) : null}
    </div>
  );
}

/** A date in the contributor's own words, read back for confirmation. */
export function RoughDateField({ onChange, disabled }: DateFieldProps) {
  const t = useTranslations("contributeAids.dates");
  const id = useId();
  const [text, setText] = useState("");
  const parsed = parseRoughDate(text);

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor={id}>{t("roughLabel")}</Label>
        <Input id={id} className={field} value={text} disabled={disabled} placeholder={t("roughPlaceholder")}
          onChange={(e) => setText(e.target.value)} />
      </div>
      {parsed ? (
        <Result value={parsed.edtf} disabled={disabled} onUse={() => onChange(parsed.edtf)}>
          <p>{t(`reading.${parsed.kind}`, { a: parsed.a, b: parsed.b ?? "" })}</p>
          {parsed.fromBs ? <p className="text-muted-foreground">{t("fromBs")}</p> : null}
        </Result>
      ) : text.trim().length > 2 ? (
        <p className="border border-border bg-muted/40 p-3 text-sm" role="status">{t("notUnderstood")}</p>
      ) : null}
    </div>
  );
}

/** Both helpers behind two buttons, for use under any date field. */
export function DateAids({ onChange, disabled }: DateFieldProps) {
  const t = useTranslations("contributeAids.dates");
  const [open, setOpen] = useState<"bs" | "rough" | null>(null);
  return (
    // Enter inside a helper must not move the question form on.
    <div className="space-y-3" onKeyDown={(e) => e.key === "Enter" && e.stopPropagation()}>
      <div className="flex flex-wrap gap-2">
        {(["rough", "bs"] as const).map((mode) => (
          <Button key={mode} type="button" variant={open === mode ? "default" : "outline"} className={cn(tap, "gap-2")}
            aria-expanded={open === mode} disabled={disabled} onClick={() => setOpen(open === mode ? null : mode)}>
            <HgIcon name={mode === "bs" ? "calendar" : "history"} className="size-4" />
            {t(`open.${mode}`)}
          </Button>
        ))}
      </div>
      {open === "bs" ? <BsDateField onChange={onChange} disabled={disabled} /> : null}
      {open === "rough" ? <RoughDateField onChange={onChange} disabled={disabled} /> : null}
    </div>
  );
}
