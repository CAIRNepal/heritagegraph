'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import {
  IconArrowDown,
  IconArrowLeft,
  IconBook2,
  IconCircleCheckFilled,
  IconCircleDashed,
  IconClockHour4,
  IconInfoCircle,
  IconLoader2,
  IconLock,
  IconSend,
  IconX,
} from '@tabler/icons-react';
import { toast } from 'sonner';

import {
  CidocEntityPicker,
  DataSourceAddPicker,
  DataSourcePicker,
} from '@/components/cidoc/cidoc-proposal-pickers';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ContributorTermsDialog } from '@/components/contribute/contributor-terms-dialog';
import { apiFetchJson, getApiErrorMessage } from '@/lib/api-client';
import { fetchContributorConsent, type ContributorConsent } from '@/lib/contributor-consent';
import { getPublicApiUrl } from '@/lib/api-base';
import { archivalPrimaryButton, archivalSecondaryButton } from '@/lib/shell-styles';
import { cn } from '@/lib/utils';
import {
  buildPatternCompletionUrl,
  parseSemanticWorkflowParams,
} from '@/lib/semantic-workflow-params';
import { useTranslations } from 'next-intl';
import { getCidocListSegment, TYPE_SCOPES, unwrapCidocList } from '@/lib/cidoc-type-scope';
import {
  coerceFkPk,
  fetchCidocEntityRowLabel,
  fetchDataSourcePickerLabel,
  normalizeUuidList,
} from '@/lib/kg-proposal-hydrate';

type PredicateRow = { id: string; code: string; label: string; description?: string };

type RelationshipProposalDetail = {
  id: string;
  status: string;
  predicate: unknown;
  subject_entity_type: unknown;
  subject_entity_id: unknown;
  object_entity_type: unknown;
  object_entity_id: unknown;
  primary_source: unknown;
  supporting_source_ids: unknown;
  temporal_scope_edtf: string;
  confidence: string;
  interpretation_note: string;
};

function normalizeEntityTypeScope(raw: unknown): string {
  const s = typeof raw === 'string' && raw.trim() ? raw.trim() : TYPE_SCOPES[0];
  return (TYPE_SCOPES as readonly string[]).includes(s) ? s : TYPE_SCOPES[0];
}

function toPositiveInt(raw: unknown): number | null {
  const n =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string'
        ? Number.parseInt(raw, 10)
        : NaN;
  return Number.isFinite(n) && Number.isInteger(n) && n >= 1 ? n : null;
}

export default function RelationshipProposalContributePage() {
  const { data: session, status } = useSession();
  const token = (session as { accessToken?: string } | null)?.accessToken;
  const [consent, setConsent] = useState<ContributorConsent | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  useEffect(() => {
    if (!token) return;
    fetchContributorConsent(token)
      .then(setConsent)
      .catch(() => setConsent(null));
  }, [token]);
  const router = useRouter();
  const searchParams = useSearchParams();
  const draftIdParam = searchParams.get('id');
  const base = getPublicApiUrl();
  const seededFromQuery = useRef(false);
  const predicateHintApplied = useRef(false);

  const [predicates, setPredicates] = useState<PredicateRow[]>([]);
  const [predicateId, setPredicateId] = useState('');
  const tScope = useTranslations('typeScopes');
  const t = useTranslations('relationshipProposalForm');
  const [subjectType, setSubjectType] = useState<string>(TYPE_SCOPES[0]);
  const [subjectId, setSubjectId] = useState<number | null>(null);
  const [subjectLabel, setSubjectLabel] = useState<string | null>(null);
  const [objectType, setObjectType] = useState<string>(TYPE_SCOPES[0]);
  const [objectId, setObjectId] = useState<number | null>(null);
  const [objectLabel, setObjectLabel] = useState<string | null>(null);
  const [primarySourceId, setPrimarySourceId] = useState('');
  const [primarySourceLabel, setPrimarySourceLabel] = useState<string | null>(null);
  const [supportingSources, setSupportingSources] = useState<
    { id: string; label: string }[]
  >([]);
  const [temporal, setTemporal] = useState('');
  // Empty until the contributor chooses: a preselected value would be a claim they never made.
  const [confidence, setConfidence] = useState('');
  const [note, setNote] = useState('');
  const [proposalId, setProposalId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draftHydrating, setDraftHydrating] = useState(false);
  const [proposalEditable, setProposalEditable] = useState(true);

  const subjectSegment = getCidocListSegment(subjectType);
  const objectSegment = getCidocListSegment(objectType);

  const supportingExcludeIds = useMemo(() => {
    const s = new Set<string>();
    if (primarySourceId.trim()) s.add(primarySourceId.trim());
    supportingSources.forEach((x) => s.add(x.id));
    return s;
  }, [primarySourceId, supportingSources]);

  const loadPredicates = useCallback(async () => {
    try {
      const data = await apiFetchJson<unknown>(
        `${base}/api/v1/cidoc/relationship-predicates/`,
        { headers: { Accept: 'application/json' } }
      );
      const list = unwrapCidocList<PredicateRow>(data);
      setPredicates(list);
      setPredicateId((prev) => prev || list[0]?.id || '');
    } catch {
      toast.error(t('toasts.predicatesFailed'));
    }
  }, [base, t]);

  useEffect(() => {
    void loadPredicates();
  }, [loadPredicates]);

  useEffect(() => {
    if (draftIdParam || seededFromQuery.current) return;

    const subt = searchParams.get('subjectType');
    const objt = searchParams.get('objectType');
    if (subt) setSubjectType(normalizeEntityTypeScope(subt));
    if (objt) setObjectType(normalizeEntityTypeScope(objt));

    const sid = toPositiveInt(searchParams.get('subjectId'));
    const oid = toPositiveInt(searchParams.get('objectId'));
    if (sid !== null) setSubjectId(sid);
    if (oid !== null) setObjectId(oid);

    const temporalHint = searchParams.get('temporal');
    if (typeof temporalHint === 'string' && temporalHint.trim()) {
      setTemporal(temporalHint.trim());
    }

    seededFromQuery.current = true;
  }, [draftIdParam, searchParams]);

  useEffect(() => {
    if (draftIdParam || !token) return;

    let cancelled = false;
    (async () => {
      if (
        subjectId !== null &&
        subjectLabel === null &&
        getCidocListSegment(subjectType)
      ) {
        const lab = await fetchCidocEntityRowLabel(token, base, subjectType, subjectId);
        if (!cancelled) setSubjectLabel(lab ?? `#${subjectId}`);
      }
      if (
        objectId !== null &&
        objectLabel === null &&
        getCidocListSegment(objectType)
      ) {
        const lab = await fetchCidocEntityRowLabel(token, base, objectType, objectId);
        if (!cancelled) setObjectLabel(lab ?? `#${objectId}`);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    base,
    draftIdParam,
    token,
    subjectId,
    objectId,
    subjectType,
    objectType,
    subjectLabel,
    objectLabel,
  ]);

  useEffect(() => {
    if (
      draftIdParam ||
      predicates.length === 0 ||
      predicateHintApplied.current
    )
      return;
    const code = searchParams.get('predicateCode');
    if (!code?.trim()) return;
    const want = code.trim().toLowerCase();
    const row = predicates.find(
      (p) =>
        p.code.toLowerCase() === want ||
        p.label.toLowerCase() === want ||
        p.label.toLowerCase().includes(want)
    );
    if (row) {
      setPredicateId(row.id);
      predicateHintApplied.current = true;
    }
  }, [draftIdParam, predicates, searchParams]);

  useEffect(() => {
    if (!token || !draftIdParam) {
      if (!draftIdParam) {
        setDraftHydrating(false);
        setProposalId(null);
        setProposalEditable(true);
      }
      return;
    }

    let cancelled = false;
    setDraftHydrating(true);
    setProposalEditable(true);

    (async () => {
      try {
        const row = await apiFetchJson<RelationshipProposalDetail>(
          `${base}/api/v1/data/relationship-proposals/${draftIdParam}/`,
          { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
        );
        if (cancelled) return;

        if (row.status !== 'draft') {
          setProposalEditable(false);
          toast.message(`This proposal is ${row.status}; it cannot be edited.`);
        }

        setProposalId(row.id);

        const predPk = coerceFkPk(row.predicate);
        if (predPk) setPredicateId(predPk);

        const subTsRaw = normalizeEntityTypeScope(row.subject_entity_type);
        const objTsRaw = normalizeEntityTypeScope(row.object_entity_type);
        if (
          typeof row.subject_entity_type === 'string' &&
          row.subject_entity_type &&
          subTsRaw !== row.subject_entity_type
        ) {
          toast.message(`Unknown subject type "${row.subject_entity_type}"; using "${subTsRaw}".`);
        }
        if (
          typeof row.object_entity_type === 'string' &&
          row.object_entity_type &&
          objTsRaw !== row.object_entity_type
        ) {
          toast.message(`Unknown object type "${row.object_entity_type}"; using "${objTsRaw}".`);
        }

        setSubjectType(subTsRaw);
        setObjectType(objTsRaw);

        const sid = toPositiveInt(row.subject_entity_id);
        const oid = toPositiveInt(row.object_entity_id);
        if (sid !== null) {
          setSubjectId(sid);
          const lab = await fetchCidocEntityRowLabel(token, base, subTsRaw, sid);
          if (!cancelled) setSubjectLabel(lab ?? `#${sid}`);
        } else {
          setSubjectId(null);
          setSubjectLabel(null);
        }
        if (oid !== null) {
          setObjectId(oid);
          const lab = await fetchCidocEntityRowLabel(token, base, objTsRaw, oid);
          if (!cancelled) setObjectLabel(lab ?? `#${oid}`);
        } else {
          setObjectId(null);
          setObjectLabel(null);
        }

        const srcPk = coerceFkPk(row.primary_source);
        if (srcPk) {
          setPrimarySourceId(srcPk);
          const lab = await fetchDataSourcePickerLabel(token, base, srcPk);
          if (!cancelled) setPrimarySourceLabel(lab);
        } else {
          setPrimarySourceId('');
          setPrimarySourceLabel(null);
        }

        const supIds = normalizeUuidList(row.supporting_source_ids);
        const supRows = await Promise.all(
          supIds.map(async (id) => ({
            id,
            label: await fetchDataSourcePickerLabel(token, base, id),
          }))
        );
        if (!cancelled) setSupportingSources(supRows);

        setTemporal(typeof row.temporal_scope_edtf === 'string' ? row.temporal_scope_edtf : '');
        const conf = typeof row.confidence === 'string' ? row.confidence : '';
        setConfidence(['certain', 'likely', 'uncertain', 'speculative'].includes(conf) ? conf : '');
        setNote(
          typeof row.interpretation_note === 'string' ? row.interpretation_note : ''
        );
      } catch (e) {
        if (!cancelled) toast.error(getApiErrorMessage(e, t('toasts.loadDraftFailed')));
      } finally {
        if (!cancelled) setDraftHydrating(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [base, draftIdParam, token, t]);

  const buildPayload = () => ({
    predicate: predicateId,
    subject_entity_type: subjectType,
    subject_entity_id: subjectId ?? 0,
    object_entity_type: objectType,
    object_entity_id: objectId ?? 0,
    primary_source: primarySourceId.trim(),
    supporting_source_ids: supportingSources.map((s) => s.id),
    temporal_scope_edtf: temporal.trim(),
    confidence,
    interpretation_note: note.trim(),
  });

  const saveDraft = async () => {
    if (!token) return;
    if (!proposalEditable) {
      toast.error(t('toasts.notEditable'));
      return;
    }
    if (subjectId === null || objectId === null) {
      toast.error(t('toasts.chooseRecords'));
      return;
    }
    setBusy(true);
    try {
      const payload = buildPayload();
      if (proposalId) {
        await apiFetchJson(`${base}/api/v1/data/relationship-proposals/${proposalId}/`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(payload),
        });
        toast.success(t('toasts.draftUpdated'));
      } else {
        const created = await apiFetchJson<{ id: string }>(
          `${base}/api/v1/data/relationship-proposals/`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify(payload),
          }
        );
        setProposalId(created.id);
        router.replace(`/contribute/relationship-proposal?id=${created.id}`, { scroll: false });
        toast.success(t('toasts.draftSaved'));
      }
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('toasts.saveFailed')));
    } finally {
      setBusy(false);
    }
  };

  const submitForReview = async (termsJustAccepted = false) => {
    if (!token) return;
    if (!termsJustAccepted && consent && !consent.accepted) {
      setTermsOpen(true);
      return;
    }
    if (!proposalEditable) {
      toast.error(t('toasts.notEditable'));
      return;
    }
    if (subjectId === null || objectId === null) {
      toast.error(t('toasts.chooseRecords'));
      return;
    }
    if (!primarySourceId.trim()) {
      toast.error(t('toasts.evidenceRequired'));
      return;
    }
    setBusy(true);
    try {
      const payload = buildPayload();
      let id = proposalId;
      if (!id) {
        const created = await apiFetchJson<{ id: string }>(
          `${base}/api/v1/data/relationship-proposals/`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify(payload),
          }
        );
        id = created.id;
        setProposalId(id);
        router.replace(`/contribute/relationship-proposal?id=${id}`, { scroll: false });
      } else {
        await apiFetchJson(`${base}/api/v1/data/relationship-proposals/${id}/`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(payload),
        });
      }
      await apiFetchJson(`${base}/api/v1/data/relationship-proposals/${id}/submit/`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      });
      toast.success(t('toasts.submitted'));
      const wfCtx = parseSemanticWorkflowParams(searchParams);
      if (wfCtx) {
        router.replace(buildPatternCompletionUrl(wfCtx.patternKey, wfCtx.stepOrder));
      } else {
        // Land on the receipt: the tracker page for this connection.
        router.push(`/contribute/my-contributions/relationship/${id}?submitted=1`);
      }
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('toasts.submitFailed')));
    } finally {
      setBusy(false);
    }
  };

  const selectedPredicate = predicates.find((p) => p.id === predicateId) ?? null;
  const connectionReady = subjectId !== null && objectId !== null && !!predicateId;
  const evidenceReady = !!primarySourceId.trim();
  const confidenceReady = !!confidence;
  const locked = draftHydrating || !proposalEditable;

  if (status === 'loading') {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-muted-foreground">
        <IconLoader2 className="size-8 animate-spin" aria-hidden />
      </div>
    );
  }

  if (!session?.user) {
    return (
      <div className="mx-auto max-w-lg space-y-4 border border-border bg-card p-8 text-center">
        <p className="text-muted-foreground">{t('signIn')}</p>
        <Button asChild className={cn(archivalPrimaryButton, 'h-11 px-5')}>
          <Link href="/auth/login">{t('signInButton')}</Link>
        </Button>
      </div>
    );
  }

  const recordSlot = (
    side: 'from' | 'to',
    type: string,
    setType: (v: string) => void,
    segment: string | null,
    id: number | null,
    label: string | null,
    onPick: (id: number, label: string) => void,
  ) => (
    <div className="border border-border bg-card p-4 md:p-5">
      <p className="label-caps text-muted-foreground">{t(side)}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
        <Select value={type} onValueChange={setType}>
          <SelectTrigger className="h-11 w-full" aria-label={`${t(side)}: ${t('type')}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TYPE_SCOPES.map((scope) => (
              <SelectItem key={scope} value={scope}>
                {tScope(scope)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {segment ? (
          <CidocEntityPicker
            token={token}
            apiSegment={segment}
            triggerClassName="h-11 w-full min-w-0"
            placeholder={t('pickPlaceholder', { type: tScope(type).toLowerCase() })}
            selectionSummary={id !== null ? label ?? `#${id}` : null}
            onSelect={onPick}
          />
        ) : (
          <p className="text-sm text-destructive">{t('unknownType')}</p>
        )}
      </div>
    </div>
  );

  const step = (n: number, titleKey: string, hintKey: string, children: React.ReactNode) => (
    <section aria-labelledby={`step-${n}`} className="space-y-4">
      <div className="flex items-start gap-4">
        <span
          aria-hidden
          className="flex size-10 shrink-0 items-center justify-center border border-foreground text-base font-semibold tabular-nums"
        >
          {n}
        </span>
        <div>
          <h2 id={`step-${n}`} className="font-serif text-2xl font-semibold leading-tight">
            {t(titleKey)}
          </h2>
          <p className="text-sm text-muted-foreground">{t(hintKey)}</p>
        </div>
      </div>
      <div className="md:pl-14">{children}</div>
    </section>
  );

  const slotText = (value: string | null, fallback: string) =>
    value ? (
      <span className="text-hero-foreground">{value}</span>
    ) : (
      <span className="border-b border-dashed border-hero-foreground/50 text-hero-foreground/60">
        {fallback}
      </span>
    );

  const checklist: { key: 'connection' | 'evidence' | 'confidence'; ok: boolean }[] = [
    { key: 'connection', ok: connectionReady },
    { key: 'evidence', ok: evidenceReady },
    { key: 'confidence', ok: confidenceReady },
  ];

  return (
    <>
      <ContributorTermsDialog
        open={termsOpen}
        consent={consent}
        token={token}
        onOpenChange={setTermsOpen}
        onAccepted={(next) => {
          setConsent(next);
          setTermsOpen(false);
          void submitForReview(true);
        }}
      />
      <div className="mx-auto w-full max-w-6xl space-y-10 pb-16">
        <header className="max-w-3xl space-y-3 pt-2">
          <h1 className="text-balance font-serif text-4xl font-semibold leading-tight tracking-tight md:text-5xl">
            {t('title')}
          </h1>
          <p className="text-pretty text-base leading-relaxed text-muted-foreground md:text-lg">
            {t('lead')}
          </p>
          {draftHydrating ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <IconLoader2 className="size-4 animate-spin" aria-hidden />
              {t('loadingDraft')}
            </p>
          ) : null}
          {draftIdParam && proposalEditable ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span>{t('editingDraft', { ref: draftIdParam.slice(0, 8) })}</span>
              <Link
                href="/contribute/relationship-proposal"
                className="text-primary underline decoration-1 underline-offset-[3px]"
              >
                {t('newProposal')}
              </Link>
            </p>
          ) : null}
          {!proposalEditable ? (
            <p role="status" className="flex items-center gap-2 border border-border bg-muted p-3 text-sm">
              <IconLock className="size-4 shrink-0" aria-hidden />
              {t('notEditable')}
            </p>
          ) : null}
        </header>

        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <fieldset
            disabled={locked}
            className="min-w-0 space-y-12 border-0 p-0 disabled:opacity-60"
          >
            {step(1, 'steps.connection', 'steps.connectionHint', (
              <div>
                {recordSlot(
                  'from',
                  subjectType,
                  (v) => {
                    setSubjectType(v);
                    setSubjectId(null);
                    setSubjectLabel(null);
                  },
                  subjectSegment,
                  subjectId,
                  subjectLabel,
                  (id, label) => {
                    setSubjectId(id);
                    setSubjectLabel(label);
                  },
                )}

                <div className="relative ml-8 border-l border-dashed border-foreground/40 py-4 pl-6">
                  <div className="space-y-3 border border-foreground bg-card p-4 md:p-5">
                    <label htmlFor="relation" className="label-caps block text-muted-foreground">
                      {t('relation')}
                    </label>
                    <Select value={predicateId} onValueChange={setPredicateId}>
                      <SelectTrigger id="relation" className="h-11 w-full text-base">
                        <SelectValue placeholder={t('relationPlaceholder')} />
                      </SelectTrigger>
                      <SelectContent>
                        {predicates.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {selectedPredicate?.description ? (
                      <div className="flex gap-3 bg-secondary p-3 text-secondary-foreground">
                        <IconInfoCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                        <div className="space-y-0.5">
                          <p className="text-xs font-medium">{t('meaning')}</p>
                          <p className="text-sm leading-relaxed">{selectedPredicate.description}</p>
                        </div>
                      </div>
                    ) : null}
                  </div>
                  <IconArrowDown
                    aria-hidden
                    className="absolute -bottom-2.5 -left-2.5 size-5 bg-background text-foreground/60"
                  />
                </div>

                {recordSlot(
                  'to',
                  objectType,
                  (v) => {
                    setObjectType(v);
                    setObjectId(null);
                    setObjectLabel(null);
                  },
                  objectSegment,
                  objectId,
                  objectLabel,
                  (id, label) => {
                    setObjectId(id);
                    setObjectLabel(label);
                  },
                )}
              </div>
            ))}

            {step(2, 'steps.evidence', 'steps.evidenceHint', (
              <div className="space-y-5 border border-border bg-card p-4 md:p-5">
                <div className="space-y-2">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    {t('mainEvidence')}
                    <span className="label-caps border border-primary/40 px-1.5 text-primary">
                      {t('required')}
                    </span>
                  </p>
                  <DataSourcePicker
                    token={token}
                    triggerClassName="h-11 w-full min-w-0"
                    placeholder={t('mainEvidencePlaceholder')}
                    selectionSummary={primarySourceLabel}
                    allowClear
                    onSelect={(uuid, label) => {
                      setPrimarySourceId(uuid);
                      setPrimarySourceLabel(label);
                      setSupportingSources((prev) => prev.filter((x) => x.id !== uuid));
                    }}
                    onClear={() => {
                      setPrimarySourceId('');
                      setPrimarySourceLabel(null);
                    }}
                  />
                </div>

                <div className="space-y-2 border-t border-border pt-5">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    {t('extraEvidence')}
                    <span className="text-xs font-normal text-muted-foreground">{t('optional')}</span>
                  </p>
                  {supportingSources.length ? (
                    <ul className="flex flex-wrap gap-2">
                      {supportingSources.map((src) => (
                        <li
                          key={src.id}
                          className="inline-flex h-9 items-center gap-2 border border-border bg-background pr-1 pl-3 text-sm"
                        >
                          <IconBook2 className="size-4 text-muted-foreground" aria-hidden />
                          <span className="max-w-[220px] truncate">{src.label}</span>
                          <button
                            type="button"
                            className="flex size-7 items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground"
                            aria-label={t('removeSource', { name: src.label })}
                            onClick={() =>
                              setSupportingSources((prev) => prev.filter((x) => x.id !== src.id))
                            }
                          >
                            <IconX className="size-4" aria-hidden />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <DataSourceAddPicker
                    token={token}
                    excludeIds={supportingExcludeIds}
                    triggerLabel={t('extraEvidence')}
                    triggerClassName="h-9 w-fit gap-2 px-4"
                    onAdd={(id, label) =>
                      setSupportingSources((prev) =>
                        prev.some((x) => x.id === id) ? prev : [...prev, { id, label }]
                      )
                    }
                  />
                </div>
              </div>
            ))}

            {step(3, 'steps.context', 'steps.contextHint', (
              <div className="space-y-6 border border-border bg-card p-4 md:p-5">
                <div className="space-y-2">
                  <Label htmlFor="ts" className="text-sm font-medium">
                    {t('when')}{' '}
                    <span className="font-normal text-muted-foreground">{t('optional')}</span>
                  </Label>
                  <Input
                    id="ts"
                    className="h-11"
                    value={temporal}
                    onChange={(e) => setTemporal(e.target.value)}
                    placeholder={t('whenPlaceholder')}
                  />
                </div>

                <fieldset className="space-y-3">
                  <legend className="text-sm font-medium">{t('confidence')}</legend>
                  <RadioGroup
                    value={confidence}
                    onValueChange={setConfidence}
                    className="grid gap-2 sm:grid-cols-2"
                  >
                    {(['certain', 'likely', 'uncertain', 'speculative'] as const).map((level) => (
                      <Label
                        key={level}
                        htmlFor={`confidence-${level}`}
                        className={cn(
                          'flex cursor-pointer items-start gap-3 border p-3 font-normal transition-colors',
                          confidence === level
                            ? 'border-primary bg-primary/5'
                            : 'border-border hover:border-foreground',
                        )}
                      >
                        <RadioGroupItem id={`confidence-${level}`} value={level} className="mt-0.5" />
                        <span className="space-y-0.5">
                          <span className="block font-medium">
                            {t(`confidenceOptions.${level}.label`)}
                          </span>
                          <span className="block text-sm leading-snug text-muted-foreground">
                            {t(`confidenceOptions.${level}.hint`)}
                          </span>
                        </span>
                      </Label>
                    ))}
                  </RadioGroup>
                </fieldset>

                <div className="space-y-2">
                  <Label htmlFor="note" className="text-sm font-medium">
                    {t('note')}{' '}
                    <span className="font-normal text-muted-foreground">{t('optional')}</span>
                  </Label>
                  <Textarea
                    id="note"
                    rows={3}
                    value={note}
                    placeholder={t('notePlaceholder')}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>
              </div>
            ))}
          </fieldset>

          <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
            <section aria-labelledby="reads-as" className="bg-hero-to p-6 text-hero-foreground">
              <h2 id="reads-as" className="label-caps text-hero-foreground/75">
                {t('preview.heading')}
              </h2>
              <p aria-live="polite" className="mt-3 font-serif text-2xl font-semibold leading-snug">
                {slotText(subjectId !== null ? subjectLabel ?? `#${subjectId}` : null, tScope(subjectType))}{' '}
                {slotText(selectedPredicate?.label ?? null, t('preview.relationSlot'))}{' '}
                {slotText(objectId !== null ? objectLabel ?? `#${objectId}` : null, tScope(objectType))}
              </p>
              {temporal.trim() ? (
                <p className="mt-2 text-sm text-hero-foreground/80">{temporal.trim()}</p>
              ) : null}
            </section>

            <section aria-labelledby="readiness" className="border border-border bg-card p-5">
              <h2 id="readiness" className="label-caps text-muted-foreground">
                {t('readiness.heading')}
              </h2>
              <ul className="mt-3 space-y-2.5">
                {checklist.map((c) => (
                  <li key={c.key} className="flex items-center gap-2.5 text-sm">
                    {c.ok ? (
                      <IconCircleCheckFilled className="size-5 shrink-0 text-success" aria-hidden />
                    ) : (
                      <IconCircleDashed className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                    )}
                    <span className={c.ok ? 'text-foreground' : 'text-muted-foreground'}>
                      {t(`readiness.${c.key}`)}
                    </span>
                    <span className="sr-only">
                      {c.ok ? t('readiness.done') : t('readiness.missing')}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="mt-5 space-y-2">
                <Button
                  type="button"
                  className={cn(archivalPrimaryButton, 'h-11 w-full gap-2')}
                  disabled={busy || locked || !confidenceReady}
                  onClick={() => void submitForReview()}
                >
                  {busy ? <IconLoader2 className="size-4 animate-spin" aria-hidden /> : <IconSend className="size-4" aria-hidden />}
                  {t('submit')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className={cn(archivalSecondaryButton, 'h-11 w-full')}
                  disabled={busy || locked}
                  onClick={() => void saveDraft()}
                >
                  {t('saveDraft')}
                </Button>
              </div>
              <p className="mt-4 flex gap-2 text-xs leading-relaxed text-muted-foreground">
                <IconClockHour4 className="mt-px size-4 shrink-0" aria-hidden />
                {t('preview.pending')}
              </p>
            </section>

            <Link
              href="/contribute"
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              <IconArrowLeft className="size-4" aria-hidden />
              {t('back')}
            </Link>
          </aside>
        </div>
      </div>
    </>
  );
}
