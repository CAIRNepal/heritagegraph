'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import {
  ArrowLeft,
  BookOpen,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock,
  ExternalLink,
  GitMerge,
  Heart,
  History,
  Loader2,
  Lock,
  Mail,
  MapPin,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  User,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { apiFetchJson, getApiErrorMessage } from '@/lib/api-client';
import { getPublicApiUrl } from '@/lib/api-base';
import { cn } from '@/lib/utils';
import { useLocale } from 'next-intl';
import { formatDate, formatDateTime } from '@/lib/format';

const API = getPublicApiUrl();
const PAGE = 20;

interface PublicContribution {
  id: string;
  entity: string | null;
  entity_reference_id: string;
  entity_name: string;
  entity_name_display: string;
  contribution_type: string;
  contribution_type_display: string;
  content: string;
  contributor_name: string;
  /** Present for reviewers only. */
  contributor_email?: string | null;
  source_description: string;
  submitted_via: string;
  /** Present for reviewers only. */
  latitude?: string | null;
  longitude?: string | null;
  status: Status;
  status_display: string;
  reviewed_by_username: string | null;
  reviewed_at: string | null;
  review_notes: string;
  promoted_entity: string | null;
  created_at: string;
}

interface Stats {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  incorporated: number;
  can_review: boolean;
}

interface Page {
  count?: number;
  next?: string | null;
  results?: PublicContribution[];
}

type Status = 'pending' | 'approved' | 'incorporated' | 'rejected';
type StatusFilter = Status | 'all';
type Decision = 'approved' | 'incorporated' | 'rejected';

/**
 * CIDOC types a QR note can be promoted into (review `target_type`).
 * Must be Django model names accepted by apps/heritage_data/qr_promotion.py.
 */
const PROMOTION_TARGETS: { value: string; label: string }[] = [
  { value: 'Monument', label: 'Monument' },
  { value: 'ArchitecturalStructure', label: 'Architectural structure' },
  { value: 'Location', label: 'Location / site' },
  { value: 'Person', label: 'Person' },
  { value: 'Deity', label: 'Deity' },
  { value: 'Event', label: 'Historical event' },
  { value: 'Festival', label: 'Festival' },
  { value: 'RitualEvent', label: 'Ritual' },
  { value: 'Tradition', label: 'Tradition' },
  { value: 'Guthi', label: 'Guthi' },
  { value: 'IconographicObject', label: 'Iconographic object' },
  { value: 'CasteGroup', label: 'Caste group' },
];

const TYPES: { value: string; label: string; icon: typeof History }[] = [
  { value: 'history', label: 'History', icon: History },
  { value: 'story', label: 'Story or legend', icon: BookOpen },
  { value: 'tradition', label: 'Tradition', icon: Users },
  { value: 'memory', label: 'Memory', icon: Heart },
  { value: 'photo', label: 'Photo description', icon: Camera },
  { value: 'correction', label: 'Correction', icon: RefreshCw },
  { value: 'other', label: 'Other', icon: Sparkles },
];
const TYPE_BY_VALUE = Object.fromEntries(TYPES.map((t) => [t.value, t]));

const STATUS: Record<Status, { label: string; icon: typeof Clock; tone: string }> = {
  pending: { label: 'Awaiting review', icon: Clock, tone: 'border-warning/40 bg-warning-soft text-warning' },
  approved: { label: 'Approved', icon: CheckCircle2, tone: 'border-success/40 bg-success/10 text-success' },
  incorporated: { label: 'Incorporated', icon: GitMerge, tone: 'border-primary/40 bg-primary/5 text-primary' },
  rejected: { label: 'Rejected', icon: XCircle, tone: 'border-destructive/40 bg-destructive/10 text-destructive' },
};

const DECISIONS: { value: Decision; label: string; hint: string; icon: typeof Clock; tone: string }[] = [
  {
    value: 'approved',
    label: 'Approve',
    hint: 'Accurate and worth keeping.',
    icon: CheckCircle2,
    tone: 'data-[on=true]:border-success data-[on=true]:bg-success/10 data-[on=true]:text-success',
  },
  {
    value: 'incorporated',
    label: 'Incorporate',
    hint: 'Already added to a record.',
    icon: GitMerge,
    tone: 'data-[on=true]:border-primary data-[on=true]:bg-primary/5 data-[on=true]:text-primary',
  },
  {
    value: 'rejected',
    label: 'Reject',
    hint: 'Wrong, spam or inappropriate.',
    icon: XCircle,
    tone: 'data-[on=true]:border-destructive data-[on=true]:bg-destructive/10 data-[on=true]:text-destructive',
  },
];

const SUBMITTED_VIA: Record<string, string> = {
  qr_scan: 'QR scan',
  web_form: 'Web form',
  mobile_app: 'Mobile app',
  field_survey: 'Field survey',
};

function relDate(d: string, locale: string) {
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return formatDate(locale, d);
}

function fullDate(d: string, locale: string) {
  return formatDateTime(locale, d);
}

interface QrContributionsViewProps {
  /** Which section opened the page: drives the way back and the sidebar. */
  from: 'contribute' | 'curate';
}

/**
 * Notes left by visitors who scanned a QR code at a heritage site.
 *
 * Every signed-in user can read them (minus the visitor's contact details and
 * location, and minus rejected notes); only reviewers and moderators decide on
 * them. The API says which via `stats.can_review`, so the page never offers a
 * button the server would refuse.
 */
export function QrContributionsView({ from }: QrContributionsViewProps) {
  const router = useRouter();
  const { data: session } = useSession();
  const token = session?.accessToken;

  const [items, setItems] = useState<PublicContribution[]>([]);
  const [count, setCount] = useState(0);
  const [nextUrl, setNextUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('pending');
  const [typeFilter, setTypeFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [selected, setSelected] = useState<PublicContribution | null>(null);
  const [decision, setDecision] = useState<Decision>('approved');
  const [notes, setNotes] = useState('');
  const [targetType, setTargetType] = useState('none');
  const [submitting, setSubmitting] = useState<string | null>(null);

  const canReview = stats?.can_review ?? false;
  const requestId = useRef(0);

  const headers = useMemo<HeadersInit>(
    () => ({ 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }),
    [token],
  );

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(id);
  }, [query]);

  const fetchStats = useCallback(async () => {
    try {
      setStats(await apiFetchJson<Stats>(`${API}/data/api/public-contributions/stats/`, { headers }));
    } catch {
      // Counts are a convenience; the list carries its own error.
    }
  }, [headers]);

  const fetchList = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ limit: String(PAGE) });
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (typeFilter !== 'all') params.set('contribution_type', typeFilter);
    if (debouncedQuery) params.set('search', debouncedQuery);
    try {
      const data = await apiFetchJson<Page | PublicContribution[]>(
        `${API}/data/api/public-contributions/?${params}`,
        { headers },
      );
      if (id !== requestId.current) return;
      const rows = Array.isArray(data) ? data : data.results ?? [];
      setItems(rows);
      setCount(Array.isArray(data) ? rows.length : data.count ?? rows.length);
      setNextUrl(Array.isArray(data) ? null : data.next ?? null);
    } catch (err) {
      if (id !== requestId.current) return;
      setError(getApiErrorMessage(err, 'Could not load QR contributions.'));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [headers, statusFilter, typeFilter, debouncedQuery]);

  const loadMore = async () => {
    if (!nextUrl) return;
    setLoadingMore(true);
    try {
      const data = await apiFetchJson<Page>(nextUrl, { headers });
      setItems((prev) => [...prev, ...(data.results ?? [])]);
      setNextUrl(data.next ?? null);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not load more contributions.'));
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (token) fetchStats();
  }, [token, fetchStats]);

  useEffect(() => {
    if (token) fetchList();
  }, [token, fetchList]);

  const refresh = () => {
    fetchList();
    fetchStats();
  };

  const open = (c: PublicContribution, preset: Decision = 'approved') => {
    setSelected(c);
    setDecision(preset);
    setNotes('');
    setTargetType('none');
  };

  const submitDecision = async (c: PublicContribution, choice: Decision, fromPanel: boolean) => {
    const promoteAs = fromPanel && choice !== 'rejected' && targetType !== 'none' ? targetType : null;
    setSubmitting(c.id);
    try {
      const result = await apiFetchJson<{ promoted_entity_id?: string | null }>(
        `${API}/data/api/public-contributions/${c.id}/review/`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            status: choice,
            review_notes: fromPanel ? notes : '',
            ...(promoteAs ? { target_type: promoteAs } : {}),
          }),
        },
      );
      const label = DECISIONS.find((d) => d.value === choice)?.label.toLowerCase() ?? choice;
      const promotedId = result?.promoted_entity_id;
      if (promotedId) {
        toast.success(`Note ${label}d and promoted`, {
          description: 'A pre-filled record is in the review queue, with provenance back to this note.',
          duration: 8000,
          action: { label: 'Open record', onClick: () => router.push(`/curation/review/${promotedId}`) },
        });
      } else {
        toast.success(`Note from ${c.entity_name_display || c.entity_name} ${label}d`);
      }
      setSelected(null);
      refresh();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not save this decision.'));
    } finally {
      setSubmitting(null);
    }
  };

  const back =
    from === 'contribute'
      ? { href: '/contribute', label: 'Contribute' }
      : { href: canReview ? '/curation/review' : '/curation/contributions', label: 'Curate' };

  const filters: { value: StatusFilter; label: string; n?: number }[] = [
    { value: 'pending', label: 'Awaiting review', n: stats?.pending },
    { value: 'approved', label: 'Approved', n: stats?.approved },
    { value: 'incorporated', label: 'Incorporated', n: stats?.incorporated },
    ...(canReview ? [{ value: 'rejected' as const, label: 'Rejected', n: stats?.rejected }] : []),
    { value: 'all', label: 'All', n: stats?.total },
  ];

  const filtered = typeFilter !== 'all' || debouncedQuery !== '';

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 pb-12">
      {/* Way back to the section the reader came from */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm">
        <Link
          href={back.href}
          className="inline-flex min-h-9 items-center gap-1.5 border border-transparent pr-2 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <ArrowLeft className="size-4" aria-hidden />
          {back.label}
        </Link>
        <ChevronRight className="size-3.5 text-muted-foreground/60" aria-hidden />
        <span aria-current="page" className="text-foreground">
          QR contributions
        </span>
      </nav>

      <header className="flex flex-col gap-4 border-b pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-start gap-4">
          <span aria-hidden className="flex size-12 shrink-0 items-center justify-center bg-secondary text-secondary-foreground">
            <QrCode className="size-6" />
          </span>
          <div className="min-w-0">
            <h1 className="font-serif text-3xl leading-tight md:text-4xl">QR contributions</h1>
            <p className="mt-1 max-w-prose text-sm text-muted-foreground md:text-base">
              Histories, stories and corrections left by visitors who scanned a QR code at a heritage site.
            </p>
          </div>
        </div>
        <Button variant="outline" onClick={refresh} disabled={loading} className="self-start sm:self-auto">
          <RefreshCw className={cn('size-4', loading && 'animate-spin motion-reduce:animate-none')} aria-hidden />
          Refresh
        </Button>
      </header>

      {stats && <AccessNote canReview={canReview} />}

      {/* Status: one row of filters that also carries the counts */}
      <div role="tablist" aria-label="Filter by status" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {filters.map((f) => {
          const on = statusFilter === f.value;
          return (
            <button
              key={f.value}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setStatusFilter(f.value)}
              className={cn(
                'inline-flex min-h-10 shrink-0 items-center gap-2 border px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                on
                  ? 'border-primary bg-primary/5 font-medium text-foreground'
                  : 'border-border text-muted-foreground hover:border-foreground hover:text-foreground',
              )}
            >
              {f.label}
              {f.n !== undefined && (
                <span
                  className={cn(
                    'min-w-6 px-1.5 text-center text-xs tabular-nums',
                    on ? 'bg-primary-fill text-primary-fill-foreground' : 'bg-muted text-foreground',
                  )}
                >
                  {f.n}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            aria-label="Search notes"
            placeholder="Search by site, note or contributor"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-10 pl-9"
          />
        </div>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger aria-label="Filter by kind of note" className="h-10 w-full sm:w-52">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Every kind of note</SelectItem>
            {TYPES.map((t) => (
              <SelectItem key={t.value} value={t.value}>
                <t.icon className="size-4" aria-hidden />
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <section aria-live="polite" aria-busy={loading}>
        {loading ? (
          <ListSkeleton />
        ) : error ? (
          <div className="flex flex-col items-center gap-3 border border-destructive/40 bg-destructive/5 px-6 py-10 text-center">
            <XCircle className="size-6 text-destructive" aria-hidden />
            <p className="font-medium">{error}</p>
            <Button variant="outline" onClick={refresh}>
              <RefreshCw className="size-4" aria-hidden />
              Try again
            </Button>
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            filtered={filtered}
            status={statusFilter}
            onClear={() => {
              setQuery('');
              setTypeFilter('all');
            }}
          />
        ) : (
          <>
            <p className="mb-2 text-xs text-muted-foreground">
              Showing {items.length} of {count}
            </p>
            <ul className="flex flex-col gap-2">
              {items.map((c) => (
                <li key={c.id}>
                  <NoteRow
                    c={c}
                    canReview={canReview}
                    busy={submitting === c.id}
                    onOpen={() => open(c)}
                    onApprove={() => submitDecision(c, 'approved', false)}
                    onReject={() => open(c, 'rejected')}
                  />
                </li>
              ))}
            </ul>
            {nextUrl && (
              <div className="mt-4 flex justify-center">
                <Button variant="outline" onClick={loadMore} disabled={loadingMore}>
                  {loadingMore && <Loader2 className="size-4 animate-spin" aria-hidden />}
                  Show more
                </Button>
              </div>
            )}
          </>
        )}
      </section>

      <Sheet open={selected !== null} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent
          side="right"
          className="field-scope w-full gap-0 p-0 sm:max-w-xl [&>button:last-child]:hidden"
        >
          {selected && (
            <NotePanel
              c={selected}
              canReview={canReview}
              decision={decision}
              onDecision={setDecision}
              notes={notes}
              onNotes={setNotes}
              targetType={targetType}
              onTargetType={setTargetType}
              submitting={submitting === selected.id}
              onSubmit={() => submitDecision(selected, decision, true)}
              onClose={() => setSelected(null)}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function AccessNote({ canReview }: { canReview: boolean }) {
  if (canReview) {
    return (
      <p className="flex items-start gap-3 border bg-muted/40 px-4 py-3 text-sm">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
        <span>
          <span className="font-medium">You can review these notes.</span>{' '}
          <span className="text-muted-foreground">
            Contributors&apos; email and location are shown to reviewers and moderators only. Use them to follow up, not
            to publish.
          </span>
        </span>
      </p>
    );
  }
  return (
    <p className="flex items-start gap-3 border bg-muted/40 px-4 py-3 text-sm">
      <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span>
        <span className="font-medium">Read-only.</span>{' '}
        <span className="text-muted-foreground">
          Reviewers and moderators approve or reject these notes. Contributors&apos; contact details and rejected notes
          stay with them.
        </span>{' '}
        <Link
          href="/curation/contributions"
          className="whitespace-nowrap underline decoration-primary underline-offset-[3px] hover:text-primary"
        >
          Apply to review
        </Link>
      </span>
    </p>
  );
}

function StatusBadge({ status }: { status: Status }) {
  const s = STATUS[status] ?? STATUS.pending;
  return (
    <span className={cn('inline-flex items-center gap-1 border px-1.5 py-0.5 text-xs font-medium', s.tone)}>
      <s.icon className="size-3.5" aria-hidden />
      {s.label}
    </span>
  );
}

function TypeTile({ type, className }: { type: string; className?: string }) {
  const Icon = (TYPE_BY_VALUE[type] ?? TYPE_BY_VALUE.other).icon;
  return (
    <span aria-hidden className={cn('flex size-9 shrink-0 items-center justify-center bg-muted text-foreground', className)}>
      <Icon className="size-4" />
    </span>
  );
}

interface NoteRowProps {
  c: PublicContribution;
  canReview: boolean;
  busy: boolean;
  onOpen: () => void;
  onApprove: () => void;
  onReject: () => void;
}

function NoteRow({ c, canReview, busy, onOpen, onApprove, onReject }: NoteRowProps) {
  const locale = useLocale();
  const pending = c.status === 'pending';
  return (
    <article className="group flex flex-col border bg-card transition-colors hover:border-foreground/40 sm:flex-row">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 gap-3 p-4 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
      >
        <TypeTile type={c.contribution_type} />
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium group-hover:underline">{c.entity_name_display || c.entity_name}</span>
            <StatusBadge status={c.status} />
            {c.promoted_entity && (
              <span className="inline-flex items-center gap-1 border px-1.5 py-0.5 text-xs text-muted-foreground">
                <GitMerge className="size-3" aria-hidden />
                Promoted
              </span>
            )}
          </span>
          <span className="line-clamp-2 text-sm text-foreground/90">{c.content}</span>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span>{c.contribution_type_display}</span>
            <span className="inline-flex items-center gap-1">
              <User className="size-3" aria-hidden />
              {c.contributor_name || 'Anonymous'}
            </span>
            <time dateTime={c.created_at} title={fullDate(c.created_at, locale)}>
              {relDate(c.created_at, locale)}
            </time>
            <span>{SUBMITTED_VIA[c.submitted_via] ?? c.submitted_via}</span>
          </span>
        </span>
      </button>
      {canReview && pending && (
        <div className="flex shrink-0 items-center gap-2 border-t px-4 py-3 sm:border-l sm:border-t-0 sm:px-3">
          <Button
            size="sm"
            variant="outline"
            onClick={onApprove}
            disabled={busy}
            className="flex-1 border-success/50 text-success hover:bg-success/10 hover:text-success sm:flex-none"
          >
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <CheckCircle2 className="size-4" aria-hidden />}
            Approve
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={onReject}
            disabled={busy}
            className="flex-1 border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive sm:flex-none"
          >
            <XCircle className="size-4" aria-hidden />
            Reject…
          </Button>
        </div>
      )}
    </article>
  );
}

interface NotePanelProps {
  c: PublicContribution;
  canReview: boolean;
  decision: Decision;
  onDecision: (d: Decision) => void;
  notes: string;
  onNotes: (s: string) => void;
  targetType: string;
  onTargetType: (s: string) => void;
  submitting: boolean;
  onSubmit: () => void;
  onClose: () => void;
}

function NotePanel({
  c,
  canReview,
  decision,
  onDecision,
  notes,
  onNotes,
  targetType,
  onTargetType,
  submitting,
  onSubmit,
  onClose,
}: NotePanelProps) {
  const locale = useLocale();
  const pending = c.status === 'pending';
  const chosen = DECISIONS.find((d) => d.value === decision)!;
  const hasGps = c.latitude && c.longitude;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SheetHeader className="flex-row items-start gap-3 border-b p-4 sm:p-5">
        <TypeTile type={c.contribution_type} className="size-10" />
        <div className="min-w-0 flex-1">
          <SheetTitle className="font-serif text-2xl leading-tight">{c.entity_name_display || c.entity_name}</SheetTitle>
          <SheetDescription className="mt-1 flex flex-wrap items-center gap-2">
            <StatusBadge status={c.status} />
            <span>{c.contribution_type_display}</span>
          </SheetDescription>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="inline-flex size-10 shrink-0 items-center justify-center border hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <X className="size-4" aria-hidden />
        </button>
      </SheetHeader>

      <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain p-4 sm:p-5">
        <section aria-label="The note">
          <blockquote className="whitespace-pre-wrap border bg-muted/40 p-4 text-[0.9375rem] leading-relaxed">
            {c.content}
          </blockquote>
          {c.source_description && (
            <div className="mt-3">
              <h3 className="text-xs font-medium text-muted-foreground">How they know this</h3>
              <p className="mt-1 text-sm">{c.source_description}</p>
            </div>
          )}
        </section>

        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 border-t pt-4 text-sm sm:grid-cols-2">
          <Fact label="Contributor" icon={User}>
            {c.contributor_name || 'Anonymous'}
          </Fact>
          <Fact label="Submitted" icon={Clock}>
            <time dateTime={c.created_at}>{fullDate(c.created_at, locale)}</time>
            <span className="text-muted-foreground"> · {SUBMITTED_VIA[c.submitted_via] ?? c.submitted_via}</span>
          </Fact>
          {canReview && c.contributor_email && (
            <Fact label="Email (reviewers only)" icon={Mail}>
              <a href={`mailto:${c.contributor_email}`} className="break-all underline decoration-primary underline-offset-[3px] hover:text-primary">
                {c.contributor_email}
              </a>
            </Fact>
          )}
          {canReview && hasGps && (
            <Fact label="Where it was sent (reviewers only)" icon={MapPin}>
              <a
                href={`https://www.openstreetmap.org/?mlat=${c.latitude}&mlon=${c.longitude}#map=18/${c.latitude}/${c.longitude}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 tabular-nums underline decoration-primary underline-offset-[3px] hover:text-primary"
              >
                {Number(c.latitude).toFixed(4)}, {Number(c.longitude).toFixed(4)}
                <ExternalLink className="size-3" aria-hidden />
              </a>
            </Fact>
          )}
          {c.entity && (
            <Fact label="Linked record" icon={GitMerge}>
              <Link href={`/knowledge/entity/view/${c.entity}`} className="underline decoration-primary underline-offset-[3px] hover:text-primary">
                Open record
              </Link>
            </Fact>
          )}
        </dl>

        {!pending && (
          <section className="space-y-2 border-t pt-4 text-sm">
            <h3 className="font-medium">Decision</h3>
            <p className="text-muted-foreground">
              {STATUS[c.status]?.label ?? c.status_display}
              {c.reviewed_by_username && <> by {c.reviewed_by_username}</>}
              {c.reviewed_at && <> on {fullDate(c.reviewed_at, locale)}</>}.
            </p>
            {c.review_notes && <p className="bg-muted/50 p-3">{c.review_notes}</p>}
            {c.promoted_entity && (
              <Link
                href={`/curation/review/${c.promoted_entity}`}
                className="inline-flex items-center gap-1 underline decoration-primary underline-offset-[3px] hover:text-primary"
              >
                Open the promoted record
                <ChevronRight className="size-3.5" aria-hidden />
              </Link>
            )}
          </section>
        )}

        {pending && !canReview && (
          <p className="flex items-start gap-2 border-t pt-4 text-sm text-muted-foreground">
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
            Waiting for a reviewer or moderator to decide.
          </p>
        )}

        {pending && canReview && (
          <section className="space-y-4 border-t pt-4" aria-labelledby="qr-decide">
            <h3 id="qr-decide" className="font-medium">
              Your decision
            </h3>
            <div role="radiogroup" aria-labelledby="qr-decide" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {DECISIONS.map((d) => {
                const on = decision === d.value;
                return (
                  <button
                    key={d.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    data-on={on}
                    onClick={() => onDecision(d.value)}
                    className={cn(
                      'flex items-start gap-2 border p-3 text-left transition-colors hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:flex-col sm:gap-1.5',
                      d.tone,
                    )}
                  >
                    <d.icon className="mt-0.5 size-4 shrink-0 sm:mt-0" aria-hidden />
                    <span>
                      <span className="block text-sm font-medium">{d.label}</span>
                      <span className="block text-xs text-muted-foreground">{d.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {decision !== 'rejected' && (
              <div className="space-y-1.5">
                <Label htmlFor="qr-promote">Also create a structured record (optional)</Label>
                <Select value={targetType} onValueChange={onTargetType}>
                  <SelectTrigger id="qr-promote" className="h-10 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No, just record the decision</SelectItem>
                    {PROMOTION_TARGETS.map((t) => (
                      <SelectItem key={t.value} value={t.value}>
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Puts a pre-filled record of this type in the review queue, with provenance back to this note.
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="qr-notes">
                {decision === 'rejected' ? 'Why reject it? (recommended)' : 'Notes for other reviewers (optional)'}
              </Label>
              <Textarea
                id="qr-notes"
                value={notes}
                onChange={(e) => onNotes(e.target.value)}
                rows={3}
                placeholder={decision === 'rejected' ? 'For example: duplicates an existing record, or no source.' : ''}
              />
            </div>
          </section>
        )}
      </div>

      {pending && canReview && (
        <div className="flex flex-col-reverse gap-2 border-t bg-background p-4 sm:flex-row sm:justify-end sm:p-5">
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            onClick={onSubmit}
            disabled={submitting}
            className={cn(
              decision === 'approved' && 'bg-success text-success-foreground hover:bg-success/90',
              decision === 'rejected' && 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
            )}
          >
            {submitting ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <chosen.icon className="size-4" aria-hidden />}
            {chosen.label} note
          </Button>
        </div>
      )}
    </div>
  );
}

function Fact({ label, icon: Icon, children }: { label: string; icon: typeof User; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5" aria-hidden />
        {label}
      </dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}

function ListSkeleton() {
  return (
    <ul className="flex flex-col gap-2" aria-label="Loading">
      {Array.from({ length: 4 }).map((_, i) => (
        <li key={i} className="flex gap-3 border p-4">
          <Skeleton className="size-9 shrink-0" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </li>
      ))}
    </ul>
  );
}

function EmptyState({ filtered, status, onClear }: { filtered: boolean; status: StatusFilter; onClear: () => void }) {
  const title = filtered
    ? 'No notes match these filters'
    : status === 'pending'
      ? 'Nothing waiting for review'
      : 'No notes here yet';
  const body = filtered
    ? 'Try another search or kind of note.'
    : status === 'pending'
      ? 'Every QR note has a decision. New ones appear here as visitors send them.'
      : 'Notes arrive when visitors scan a HeritageGraph QR code at a site and write what they know.';
  return (
    <div className="flex flex-col items-center gap-3 border border-dashed px-6 py-12 text-center">
      <span aria-hidden className="flex size-12 items-center justify-center bg-muted">
        {status === 'pending' && !filtered ? <CheckCircle2 className="size-6 text-success" /> : <QrCode className="size-6 text-muted-foreground" />}
      </span>
      <p className="font-serif text-xl">{title}</p>
      <p className="max-w-sm text-sm text-muted-foreground">{body}</p>
      {filtered && (
        <Button variant="outline" onClick={onClear}>
          Clear filters
        </Button>
      )}
    </div>
  );
}
