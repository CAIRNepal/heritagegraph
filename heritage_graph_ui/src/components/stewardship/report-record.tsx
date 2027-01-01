"use client";

import { IconCircleCheck, IconFlag } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorMessage } from "@/lib/api-client";
import { archivalSecondaryButton } from "@/lib/shell-styles";
import { cn } from "@/lib/utils";

import { useStewardshipApi } from "./shared";

const CONCERNS = ["privacy", "cultural", "incorrect", "rights", "other"];

interface ReportRecordButtonProps {
  /** Public reference of the record (`Q123` or `hg-person-4`). Without it the form asks. */
  recordRef?: string;
  label?: string;
  onSent?: () => void;
}

/** Lets anyone, signed in or not, raise a concern about a published record. */
export function ReportRecordButton({ recordRef, label, onSent }: ReportRecordButtonProps) {
  const t = useTranslations("stewardship.report");
  const { call } = useStewardshipApi();
  const [open, setOpen] = useState(false);
  const [record, setRecord] = useState("");
  const [concern, setConcern] = useState("");
  const [explanation, setExplanation] = useState("");
  const [contact, setContact] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const ref = recordRef ?? record.trim();
    if (!ref || !concern || explanation.trim().length < 10) {
      setError(t("incomplete"));
      return;
    }
    setState("sending");
    setError(null);
    try {
      await call("reports/", "POST", { record: ref, concern, explanation: explanation.trim(), contact: contact.trim() });
      setState("sent");
      onSent?.();
    } catch (err) {
      setError(getApiErrorMessage(err));
      setState("idle");
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next && state === "sent") {
          setRecord("");
          setConcern("");
          setExplanation("");
          setContact("");
          setState("idle");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className={cn(archivalSecondaryButton, "h-11 gap-2 px-4")}>
          <IconFlag aria-hidden className="size-4" />
          {label ?? t("button")}
        </Button>
      </DialogTrigger>
      <DialogContent className="field-scope max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("lead")}</DialogDescription>
        </DialogHeader>
        {state === "sent" ? (
          <p role="status" className="flex items-start gap-2.5 text-sm">
            <IconCircleCheck aria-hidden className="size-5 shrink-0" />
            {t("sent")}
          </p>
        ) : (
          <form onSubmit={submit} className="space-y-4 text-sm" noValidate>
            {recordRef ? null : (
              <label className="block space-y-1.5">
                <span className="font-medium">{t("record")}</span>
                <Input value={record} onChange={(e) => setRecord(e.target.value)} placeholder="hg-person-4" />
              </label>
            )}
            <div className="space-y-1.5">
              <span className="font-medium">{t("concern")}</span>
              <Select value={concern} onValueChange={setConcern}>
                <SelectTrigger aria-label={t("concern")} className="w-full data-[size=default]:h-11">
                  <SelectValue placeholder={t("choose")} />
                </SelectTrigger>
                <SelectContent>
                  {CONCERNS.map((c) => (
                    <SelectItem key={c} value={c}>
                      {t(`concerns.${c}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="block space-y-1.5">
              <span className="font-medium">{t("explanation")}</span>
              <Textarea value={explanation} maxLength={4000} rows={4} onChange={(e) => setExplanation(e.target.value)} />
            </label>
            <label className="block space-y-1.5">
              <span className="font-medium">{t("contact")}</span>
              <Input value={contact} maxLength={255} onChange={(e) => setContact(e.target.value)} />
              <span className="block text-muted-foreground">{t("contactHelp")}</span>
            </label>
            {error ? (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            ) : null}
            <Button type="submit" className="h-11 px-5" disabled={state === "sending"}>
              {state === "sending" ? t("sending") : t("send")}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
