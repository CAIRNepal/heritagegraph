'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Globe } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ConfirmActionDialog } from '@/components/confirm-action-dialog';
import { apiFetchJson, getApiErrorMessage } from '@/lib/api-client';
import { glassCard } from '@/lib/design';
import {
  publicationActions,
  publicationSummary,
  type PublicationAction,
  type PublicationInfo,
} from '@/lib/publication-actions';

interface PublicationControlsProps {
  publication: PublicationInfo;
  recordName: string;
  /** Public API origin; the server supplies the rest of the path. */
  apiBase: string;
  headers: HeadersInit;
  /** Called after a successful change so the workspace can reload. */
  onChanged: () => void | Promise<void>;
}

/**
 * Publish / Unpublish for the record under review.
 *
 * Accepting a contribution never publishes it: a reviewer decides that here, as a
 * separate step. Every change goes through the server's audited `set-visibility`
 * action, which enforces who may publish and every publication rule again.
 */
export function PublicationControls({
  publication,
  recordName,
  apiBase,
  headers,
  onChanged,
}: PublicationControlsProps) {
  const [pending, setPending] = useState<PublicationAction | null>(null);
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const actions = publicationActions(publication);
  const publish = actions.find((a) => a.target === 'public');

  const apply = async () => {
    if (!pending) return;
    setIsSubmitting(true);
    try {
      await apiFetchJson(`${apiBase}${publication.set_visibility_path}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ visibility: pending.target, reason: reason.trim() }),
      });
      toast.success(
        pending.target === 'public'
          ? 'Record published'
          : `Record is now ${pending.target}`,
      );
      setPending(null);
      setReason('');
      await onChanged();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not change this record’s visibility.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <ConfirmActionDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending?.target === 'public' ? 'Publish this record?' : `${pending?.label ?? ''}?`}
        description={
          <div className="space-y-3">
            <p>
              <span className="font-medium text-foreground">{recordName}</span>
              {pending?.target === 'public'
                ? ' will be visible to everyone on the public site, API and exports.'
                : ' will no longer be served publicly.'}{' '}
              This change is logged.
            </p>
            <div className="space-y-1">
              <Label htmlFor="visibility-reason" className="text-xs">
                Reason (optional, kept in the audit trail)
              </Label>
              <Textarea
                id="visibility-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
              />
            </div>
          </div>
        }
        confirmLabel={pending?.label ?? 'Confirm'}
        confirmVariant={pending?.variant === 'destructive' ? 'destructive' : 'default'}
        onConfirm={apply}
        isPending={isSubmitting}
      />

      <div className={glassCard}>
        <div className="p-5 border-b border-primary/30">
          <h3 className="font-bold flex items-center gap-2 text-primary dark:text-primary">
            <Globe className="h-5 w-5 text-primary" /> Publication
          </h3>
          <p className="text-xs text-muted-foreground mt-1">
            Accepting does not publish. Publishing is a separate, audited step.
          </p>
        </div>
        <div className="p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Badge variant={publication.is_public ? 'default' : 'secondary'} className="capitalize">
              {publication.visibility}
            </Badge>
            <span className="text-sm text-primary dark:text-primary">{publicationSummary(publication)}</span>
          </div>

          {publication.visibility_review_needed && (
            <p className="text-xs text-warning">
              This legacy record was made public automatically and needs a sensitivity check. Confirm
              or change its visibility below.
            </p>
          )}

          {publish && !publish.enabled && (
            <ul className="list-disc pl-5 text-sm text-muted-foreground space-y-1">
              {publish.blockedBy.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap gap-2">
            {actions.map((action) => (
              <Button
                key={action.target}
                type="button"
                size="sm"
                variant={action.variant}
                disabled={!action.enabled}
                onClick={() => setPending(action)}
              >
                {action.label}
              </Button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
