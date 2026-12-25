"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ReviewComment } from "@/lib/dataset-submission/types";

interface ReviewCommentEditorProps {
  comments: ReviewComment[];
  onChange: (comments: ReviewComment[]) => void;
}

/** One row per thing to fix, tied to a record and optionally one of its properties. */
export function ReviewCommentEditor({ comments, onChange }: ReviewCommentEditorProps) {
  const t = useTranslations("datasetModeration");
  const set = (index: number, patch: Partial<ReviewComment>) =>
    onChange(comments.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  const fields = [
    ["subject", "commentSubject"],
    ["property", "commentProperty"],
    ["comment", "commentText"],
  ] as const;

  return (
    <div className="flex flex-col gap-2">
      {comments.map((c, i) => (
        <div key={i} className="flex flex-col gap-2 border p-2 sm:flex-row">
          {fields.map(([field, label]) => (
            <Input
              key={field}
              aria-label={`${t(label)} ${i + 1}`}
              placeholder={t(label)}
              value={c[field]}
              onChange={(e) => set(i, { [field]: e.target.value })}
            />
          ))}
          <Button type="button" variant="outline" onClick={() => onChange(comments.filter((_, j) => j !== i))}>
            {t("commentRemove")}
          </Button>
        </div>
      ))}
      <div>
        <Button
          type="button"
          variant="outline"
          onClick={() => onChange([...comments, { subject: "", property: "", comment: "" }])}
        >
          {t("commentAdd")}
        </Button>
      </div>
    </div>
  );
}
