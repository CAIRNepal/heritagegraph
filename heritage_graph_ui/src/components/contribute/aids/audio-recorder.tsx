"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { tap } from "./common";

type Phase = "idle" | "asking" | "recording" | "recorded" | "denied" | "unsupported" | "failed";

const EXTENSION: Record<string, string> = { "audio/webm": "webm", "audio/mp4": "m4a", "audio/ogg": "ogg" };

/**
 * Records a spoken account and hands it to the upload form as a file, only once
 * the contributor states that the speaker agreed. The microphone is requested on
 * tap and released when recording stops. Playback goes through Web Audio, which
 * the content security policy allows (it has no `media-src` for blob URLs).
 */
export function AudioRecorder({ onFile }: { onFile: (file: File | null) => void }) {
  const t = useTranslations("contributeAids.audio");
  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [playing, setPlaying] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const deliver = useRef(onFile);
  deliver.current = onFile;

  const stopPlayback = useCallback(() => {
    void audio.current?.close();
    audio.current = null;
    setPlaying(false);
  }, []);

  useEffect(
    () => () => {
      const r = recorder.current;
      if (r) {
        r.onstop = null;
        r.stream.getTracks().forEach((track) => track.stop());
      }
      void audio.current?.close();
    },
    [],
  );

  useEffect(() => {
    if (phase !== "recording") return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  const start = async () => {
    stopPlayback();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setPhase("unsupported");
      return;
    }
    setPhase("asking");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const type = (rec.mimeType || "audio/webm").split(";")[0];
        const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
        setFile(new File(chunks, `spoken-account-${stamp}.${EXTENSION[type] ?? "webm"}`, { type }));
        setPhase("recorded");
      };
      recorder.current = rec;
      setSeconds(0);
      setFile(null);
      setConsent(false);
      deliver.current(null);
      rec.start();
      setPhase("recording");
    } catch (e) {
      setPhase(e instanceof DOMException && e.name === "NotAllowedError" ? "denied" : "failed");
    }
  };

  const play = async () => {
    if (!file) return;
    if (playing) return stopPlayback();
    try {
      const ctx = new AudioContext();
      audio.current = ctx;
      const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.onended = () => setPlaying(false);
      source.start();
      setPlaying(true);
    } catch {
      setPhase("failed");
    }
  };

  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <div className="space-y-3 border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center bg-primary/10 text-primary">
          <HgIcon name="oral-history" className="size-6" />
        </span>
        <div>
          <p className="font-medium">{t("title")}</p>
          <p className="text-sm leading-relaxed text-muted-foreground">{t("agree")}</p>
        </div>
      </div>

      {phase === "recording" ? (
        <div className="flex items-center gap-3 border border-destructive/50 bg-destructive/10 p-3" role="status">
          <span className="size-3 animate-pulse bg-destructive motion-reduce:animate-none" aria-hidden />
          <span className="text-sm font-medium">{t("recording")}</span>
          <span className="ml-auto font-mono text-sm">{time}</span>
        </div>
      ) : null}
      {phase === "denied" || phase === "unsupported" || phase === "failed" ? (
        <p className="border border-warning/40 bg-warning/5 p-3 text-sm" role="alert">{t(phase)}</p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {phase === "recording" ? (
          <Button type="button" className={tap} onClick={() => recorder.current?.stop()}>{t("stop")}</Button>
        ) : (
          <Button type="button" variant={file ? "outline" : "default"} className={cn(tap, "gap-2")}
            disabled={phase === "asking"} onClick={() => void start()}>
            <HgIcon name="oral-history" className="size-4" />
            {phase === "asking" ? t("asking") : file ? t("again") : t("record")}
          </Button>
        )}
        {file && phase === "recorded" ? (
          <Button type="button" variant="outline" className={tap} onClick={() => void play()}>
            {playing ? t("stopPlayback") : t("play")}
          </Button>
        ) : null}
      </div>

      {file && phase === "recorded" ? (
        <label className={cn(tap, "flex items-start gap-3 text-sm")}>
          <input type="checkbox" className="mt-0.5 size-5 accent-primary" checked={consent}
            onChange={(e) => {
              setConsent(e.target.checked);
              deliver.current(e.target.checked ? file : null);
            }} />
          <span>{consent ? t("attached") : t("consent")}</span>
        </label>
      ) : null}
    </div>
  );
}
