"use client";

import { useState } from "react";
import { ChevronLeft } from "lucide-react";
import { HgIcon } from "@/components/hg-icon";
import type { MessageValues } from "@/i18n/translate";
import { byokChat, ByokError, listByokModels } from "@/lib/chat/byok-client";
import { BYOK_PROVIDERS, byokProvider, DEFAULT_BYOK_PROVIDER_ID } from "@/lib/chat/byok-providers";
import { clearByok, saveByok, setByokEnabled, useByok, type ByokConfig } from "@/lib/chat/byok-store";
import { useT } from "@/lib/use-t";
import { cn } from "@/lib/utils";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const FIELD = `w-full border border-border bg-background px-2 py-1.5 font-mono text-xs ${FOCUS}`;
const BUTTON = `border border-border px-2.5 py-1.5 text-xs hover:bg-surface-container disabled:opacity-40 ${FOCUS}`;

/** A sentence for a failure from the visitor's own provider. `t` is `useT("chat")`. */
export function byokMessage(error: unknown, t: (key: string, values?: MessageValues) => string): string {
  if (!(error instanceof ByokError)) return t("errors.generic");
  const vendor = error.details.vendor;
  const sentence = t(`byok.errors.${error.code}`);
  return vendor ? `${sentence} ${t("byok.errors.vendorSaid", { message: vendor })}` : sentence;
}

function initialDraft(config: ByokConfig | null): ByokConfig {
  if (config) return config;
  const p = byokProvider(DEFAULT_BYOK_PROVIDER_ID);
  return { providerId: p.id, baseUrl: p.baseUrl, apiStyle: p.apiStyle, apiKey: "", model: p.modelHint, remember: false };
}

/** Plain http only for a server on this computer. */
function validBaseUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" || (u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname));
  } catch {
    return false;
  }
}

export function ModelSettings({ onClose }: { onClose: () => void }) {
  const t = useT("chat");
  const { config, enabled } = useByok();
  const [own, setOwn] = useState(Boolean(config && enabled));
  const [draft, setDraft] = useState(() => initialDraft(config));
  const [models, setModels] = useState<string[]>([]);
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const provider = byokProvider(draft.providerId);
  const urlOk = validBaseUrl(draft.baseUrl);
  const complete = urlOk && (!provider.needsKey || !!draft.apiKey.trim()) && !!draft.model.trim();
  let host = "";
  try {
    host = new URL(draft.baseUrl).host;
  } catch {
    /* shown as invalid below */
  }

  function change<K extends keyof ByokConfig>(key: K, value: ByokConfig[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
    setNote(null);
  }

  function choose(next: boolean) {
    setOwn(next);
    // A saved key switches on and off at once; a new one waits for Save.
    if (config) setByokEnabled(next);
  }

  async function probe(run: () => Promise<string>) {
    setBusy(true);
    setNote(null);
    try {
      setNote({ error: false, text: await run() });
    } catch (e) {
      setNote({ error: true, text: byokMessage(e, t) });
    } finally {
      setBusy(false);
    }
  }

  const sources = [
    { id: false, label: "HeritageGraph", hint: t("byok.hostedHint"), icon: "stupa" as const },
    { id: true, label: t("byok.own"), hint: t("byok.ownHint"), icon: "settings" as const },
  ];

  return (
    <div className="flex-1 overflow-y-auto p-3">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[12px] font-semibold">{t("model.settings")}</p>
        <button type="button" onClick={onClose} className={`flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-foreground ${FOCUS}`}>
          <ChevronLeft size={12} aria-hidden />
          {t("byok.back")}
        </button>
      </div>

      <div role="radiogroup" aria-label={t("model.settings")} className="grid grid-cols-2 gap-1.5">
        {sources.map((s) => (
          <button
            key={s.label}
            type="button"
            role="radio"
            aria-checked={own === s.id}
            onClick={() => choose(s.id)}
            className={cn("flex flex-col items-start gap-1 border px-2.5 py-2 text-left", FOCUS, own === s.id ? "border-primary bg-surface-container" : "border-border hover:border-foreground")}
          >
            <span className="flex items-center gap-1.5 text-[12px] font-medium">
              <HgIcon name={s.icon} size={13} className="text-primary" />
              {s.label}
            </span>
            <span className="text-[11px] leading-snug text-muted-foreground">{s.hint}</span>
          </button>
        ))}
      </div>

      {!own ? (
        <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
          {t("byok.hostedNote")}
        </p>
      ) : (
        <div className="mt-3 grid gap-3 text-xs">
          <p className="flex gap-2 border border-border bg-surface-container px-3 py-2 leading-relaxed">
            <HgIcon name="provenance" size={16} className="shrink-0" />
            {host ? t("byok.privacy", { host }) : t("byok.privacyNoHost")}
          </p>
          <label className="grid gap-1">
            {t("byok.provider")}
            <select
              className={FIELD}
              value={draft.providerId}
              onChange={(e) => {
                const p = byokProvider(e.target.value);
                setDraft((d) => ({ ...d, providerId: p.id, baseUrl: p.id === "custom" ? d.baseUrl : p.baseUrl, apiStyle: p.apiStyle, model: p.modelHint }));
                setModels([]);
                setNote(null);
              }}
            >
              {BYOK_PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            {t("byok.baseUrl")}
            <input className={FIELD} value={draft.baseUrl} onChange={(e) => change("baseUrl", e.target.value)} inputMode="url" autoComplete="off" spellCheck={false} />
            {draft.baseUrl !== "" && !urlOk && <span className="text-error">{t("byok.baseUrlInvalid")}</span>}
          </label>
          {provider.id !== "ollama" && (
            <label className="grid gap-1">
              {t("byok.apiKey")}{provider.needsKey ? "" : ` ${t("byok.optional")}`}
              <input type="password" className={FIELD} value={draft.apiKey} onChange={(e) => change("apiKey", e.target.value)} autoComplete="off" spellCheck={false} />
            </label>
          )}
          <label className="grid gap-1">
            {t("byok.model")}
            <input className={FIELD} value={draft.model} list="hg-chat-models" onChange={(e) => change("model", e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
          <datalist id="hg-chat-models">
            {models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          <button
            type="button"
            className={`w-fit underline ${FOCUS}`}
            disabled={!urlOk || busy}
            onClick={() =>
              void probe(async () => {
                const list = await listByokModels(draft);
                setModels(list);
                return list.length ? t("byok.modelsFound", { count: list.length }) : t("byok.noModels");
              })
            }
          >
            {t("byok.listModels")}
          </button>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={draft.remember} onChange={(e) => change("remember", e.target.checked)} />
            <span>
              {t("byok.remember")}
              <span className="block text-muted-foreground">{t("byok.rememberHint")}</span>
            </span>
          </label>
          {note && (
            <p role="status" className={note.error ? "text-error" : "text-success"}>
              {note.text}
            </p>
          )}
          <div className="flex items-center justify-between gap-2">
            {config ? (
              <button type="button" className={`text-error ${FOCUS}`} onClick={() => { clearByok(); onClose(); }}>
                {t("byok.remove")}
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button
                type="button"
                className={BUTTON}
                disabled={!complete || busy}
                onClick={() =>
                  void probe(async () => {
                    await byokChat({ config: draft, system: "Reply with the single word: ready", messages: [{ role: "user", content: "ping" }], maxTokens: 16, timeoutMs: 30_000 });
                    return t("byok.testOk");
                  })
                }
              >
                {t("byok.test")}
              </button>
              <button
                type="button"
                className={`bg-primary-fill px-2.5 py-1.5 text-xs text-primary-fill-foreground disabled:opacity-40 ${FOCUS}`}
                disabled={!complete}
                onClick={() => {
                  saveByok({ ...draft, baseUrl: draft.baseUrl.trim(), apiKey: draft.apiKey.trim(), model: draft.model.trim() });
                  onClose();
                }}
              >
                {t("byok.save")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
