'use client';

import { useLocale } from 'next-intl';
import { formatDate } from '@/lib/format';
import { getPublicApiUrl } from '@/lib/api-base';
import React, { useCallback, useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import { useParams, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { ListPager } from '@/components/list-pager';
import { ListSkeleton } from '@/components/list-states';
import { useListState } from '@/hooks/use-list-state';
import { toListPage, usePagedList } from '@/hooks/use-paged-list';
import { limitOffsetSearchParams } from '@/lib/drf-pagination';
import { resolveMediaSrc } from '@/lib/resolve-media-src';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';

import { apiFetch, apiFetchJson, getApiErrorMessage } from '@/lib/api-client';
import { socialProfileUrl, normalizeSocialLinksForSave, tryNormalizeExistingUrlOrDomain, type SocialPlatform } from '@/lib/social-profile-urls';
import Link from 'next/link';
import {
  Mail,
  Edit3,
  Building,
  User,
  Globe,
  Twitter,
  Linkedin,
  Github,
  Facebook,
  Instagram,
  Copy,
  CheckCheck,
  Award,
  MapPin,
  GraduationCap,
  Calendar,
  Camera,
  Shield,
  FileText,
  MessageSquare,
  ClipboardList,
  ExternalLink,
  Plus,
  Pencil,
  Check,
  X,
  Loader2,
} from 'lucide-react';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */
type CustomSession = {
  accessToken?: string;
  user?: { username?: string; slug?: string | null; name?: string | null; email?: string | null; image?: string | null };
};

type OrgMembership = {
  id: string;
  name: string;
  short_name: string;
  role: string;
  logo: string | null;
};

type UserData = {
  user_id?: string;
  slug?: string;
  username: string;
  email: string;
  first_name: string;
  middle_name?: string;
  last_name: string;
  biography?: string;
  area_of_expertise?: string;
  country?: string;
  organization?: string;
  position?: string;
  university_school?: string;
  social_links?: Record<string, string>;
  website_link?: string;
  score?: number;
  member_since?: string;
  profile_image?: string | null;
  avatar_url?: string | null;
  organizations?: OrgMembership[];
};

type ActivityItem = {
  activity_id: string;
  /** null for system steps of a dataset upload (validation, import). */
  user: { username: string } | null;
  activity_type: string;
  comment: string | null;
  created_at: string;
  entity_id?: string;
  entity_name?: string | null;
  /** 'dataset' for dataset-upload history (only the uploader and moderators see it). */
  kind?: 'dataset';
  submission_id?: string;
  dataset_status_label?: string;
};

type TabKey = 'contributions' | 'reviews' | 'comments' | 'activity';

type CulturalEntityListItem = {
  entity_id: string;
  name: string;
  category: string;
  status: string;
  created_at: string;
};

type ProfileComment = {
  comment_id: string;
  comment: string;
  created_at: string;
  entity_id: string;
  entity_name?: string | null;
};

type ReviewProfileItem = {
  id: string;
  entity_id: string;
  entity_name?: string | null;
  verdict: string;
  created_at: string;
};

const ACTIVITY_TYPE_LABEL: Record<string, string> = {
  submitted: 'Submitted',
  accepted: 'Accepted',
  rejected: 'Rejected',
  revised: 'Revised',
  commented: 'Commented',
  escalated: 'Escalated to expert',
  changes_requested: 'Changes requested',
  flagged: 'Flagged',
  conflict_resolved: 'Conflict resolved',
};

const VERDICT_LABEL: Record<string, string> = {
  accept: 'Accept',
  accept_with_edits: 'Accept with edits',
  request_changes: 'Request changes',
  reject: 'Reject',
  escalate: 'Escalate to expert',
};

const API = getPublicApiUrl();

const SOCIAL_ICONS: Record<string, typeof Twitter> = {
  twitter: Twitter,
  linkedin: Linkedin,
  github: Github,
  facebook: Facebook,
  instagram: Instagram,
};

function relTime(locale: string, d: string) {
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return formatDate(locale, d);
}

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */
export default function UserProfilePage() {
  const locale = useLocale();
  const params = useParams();
  const router = useRouter();
  const slug = params.slug as string;
  const { data: sessionData } = useSession();
  const session = sessionData as CustomSession | null;
  const isOwn = session?.user?.slug === slug || session?.user?.username === slug;

  const [user, setUser] = useState<UserData | null>(null);
  const [loading, setLoading] = useState(true);
  const view = useListState({ filters: { tab: 'contributions' } });
  const tab = view.filters.tab as TabKey;
  const contributionList = useListState({ prefix: 'contributions' });
  const reviewList = useListState({ prefix: 'reviews' });
  const commentList = useListState({ prefix: 'comments' });
  const activityList = useListState({ prefix: 'activity' });
  const [updating, setUpdating] = useState(false);
  const [emailCopied, setEmailCopied] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [resolvedSlug, setResolvedSlug] = useState<string>(slug);
  const imgRef = useRef<HTMLInputElement>(null);
  // The tabs must be fetched as the signed-in viewer: anonymously the API only
  // returns published records, so pending contributions, reviews and comments
  // on unpublished records (and dataset history) all came back empty.
  const accessToken = (session as { accessToken?: string } | null)?.accessToken;
  const authHeaders = React.useMemo<HeadersInit>(
    () => ({ Accept: 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) }),
    [accessToken],
  );
  const profileAbortRef = useRef<AbortController | null>(null);

  const [editingHandle, setEditingHandle] = useState(false);
  const [handleDraft, setHandleDraft] = useState('');
  const [handleSaving, setHandleSaving] = useState(false);
  const [handleError, setHandleError] = useState('');
  const handleInputRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    first_name: '', middle_name: '', last_name: '',
    biography: '', area_of_expertise: '', country: '',
    organization: '', position: '', university_school: '',
    website_link: '', twitter: '', linkedin: '', github: '', facebook: '', instagram: '',
  });

  // Fetch user profile — try UUID slug first, fall back to username lookup
  useEffect(() => {
    (async () => {
      profileAbortRef.current?.abort();
      const controller = new AbortController();
      profileAbortRef.current = controller;
      try {
        // Check if slug looks like a UUID
        const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug);
        
        const profileUrl = isUUID
          ? `${API}/data/api/user/${slug}/`
          : `${API}/data/api/user/by-username/${slug}/`;
        const data = await apiFetchJson<UserData>(profileUrl, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        setUser(data);
        // Store the actual UUID slug for subsequent API calls
        if (data.slug) {
          setResolvedSlug(data.slug);
        }
        setForm({
          first_name: data.first_name || '',
          middle_name: data.middle_name || '',
          last_name: data.last_name || '',
          biography: data.biography || '',
          area_of_expertise: data.area_of_expertise || '',
          country: data.country || '',
          organization: data.organization || '',
          position: data.position || '',
          university_school: data.university_school || '',
          website_link: data.website_link || '',
          twitter: data.social_links?.twitter || '',
          linkedin: data.social_links?.linkedin || '',
          github: data.social_links?.github || '',
          facebook: data.social_links?.facebook || '',
          instagram: data.social_links?.instagram || '',
        });
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        toast.error(getApiErrorMessage(err, 'Could not load this profile.'));
      } finally {
        setLoading(false);
      }
    })();
    return () => profileAbortRef.current?.abort();
  }, [slug]);

  // Each tab loads its own page when it is opened, and shows its own error.
  const uid = user?.user_id;
  const username = user?.username;
  const profilePage = useCallback(
    async <T,>(path: string, who: Record<string, string>, page: number, pageSize: number) =>
      toListPage(
        await apiFetchJson<{ results?: T[]; count?: number } | T[]>(
          `${API}${path}?${limitOffsetSearchParams(page, pageSize, who)}`,
          { headers: authHeaders },
        ),
      ),
    [authHeaders],
  );
  const loadContributions = useCallback(
    () => profilePage<CulturalEntityListItem>('/data/api/cultural-entities/', { contributor: String(uid) }, contributionList.page, contributionList.pageSize),
    [profilePage, uid, contributionList.page, contributionList.pageSize],
  );
  const loadReviews = useCallback(
    () => profilePage<ReviewProfileItem>('/data/api/review-decisions-profile/', { reviewer: String(uid) }, reviewList.page, reviewList.pageSize),
    [profilePage, uid, reviewList.page, reviewList.pageSize],
  );
  const loadComments = useCallback(
    () => profilePage<ProfileComment>('/data/api/comments/', { user_id: String(uid) }, commentList.page, commentList.pageSize),
    [profilePage, uid, commentList.page, commentList.pageSize],
  );
  // Record activity, plus dataset-upload history when the viewer may see it.
  // Each feed is asked for its first page * pageSize rows, then merged and cut.
  const loadActivity = useCallback(async () => {
    const want = activityList.page * activityList.pageSize;
    const who = { username: String(username) };
    const [records, datasets] = await Promise.allSettled([
      profilePage<ActivityItem>('/data/api/activities/', who, 1, want),
      accessToken
        ? profilePage<ActivityItem>('/api/v1/data/dataset-submissions/activity/', who, 1, want)
        : Promise.resolve({ results: [] as ActivityItem[], count: 0 }),
    ]);
    if (records.status === 'rejected') throw records.reason;
    const extra = datasets.status === 'fulfilled' ? datasets.value : { results: [], count: 0 };
    const merged = [...records.value.results, ...extra.results].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );
    return { results: merged.slice(want - activityList.pageSize, want), count: records.value.count + extra.count };
  }, [profilePage, username, accessToken, activityList.page, activityList.pageSize]);

  const contributions = usePagedList(uid && tab === 'contributions' ? loadContributions : null);
  const reviewDecisions = usePagedList(uid && tab === 'reviews' ? loadReviews : null);
  const profileComments = usePagedList(uid && tab === 'comments' ? loadComments : null);
  const activities = usePagedList(username && tab === 'activity' ? loadActivity : null);

  const copyEmail = () => {
    if (user?.email) {
      navigator.clipboard.writeText(user.email);
      setEmailCopied(true);
      setTimeout(() => setEmailCopied(false), 2000);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm(f => ({ ...f, [e.target.name]: e.target.value }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpdating(true);
    try {
      const { website_link, social_links: sl } = normalizeSocialLinksForSave(form);
      const body = {
        username: user?.username,
        email: user?.email,
        first_name: form.first_name,
        last_name: form.last_name,
        middle_name: form.middle_name || undefined,
        biography: form.biography,
        area_of_expertise: form.area_of_expertise,
        country: form.country,
        organization: form.organization,
        position: form.position,
        university_school: form.university_school,
        website_link,
        social_links: { ...sl },
      };
      const updated = await apiFetchJson<UserData>(`${API}/data/api/user/${resolvedSlug}/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.accessToken ?? ''}`,
        },
        body: JSON.stringify(body),
      });
      setUser(updated);
      setForm(f => ({
        ...f,
        website_link: updated.website_link || '',
        twitter: updated.social_links?.twitter || '',
        linkedin: updated.social_links?.linkedin || '',
        github: updated.social_links?.github || '',
        facebook: updated.social_links?.facebook || '',
        instagram: updated.social_links?.instagram || '',
      }));
      toast.success('Profile updated');
      setIsEditOpen(false);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update your profile.'));
    } finally {
      setUpdating(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('profile_image', file);
    try {
      const res = await apiFetch(`${API}/data/api/user/profile-image/`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session?.accessToken ?? ''}` },
        body: fd,
      });
      const data = await res.json();
      setUser(u => u ? { ...u, profile_image: data.profile_image } : u);
      toast.success('Profile image updated');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not upload this image.'));
    }
  };

  const startEditingHandle = () => {
    setHandleDraft(user?.username || '');
    setHandleError('');
    setEditingHandle(true);
    setTimeout(() => handleInputRef.current?.focus(), 0);
  };

  const cancelEditingHandle = () => {
    setEditingHandle(false);
    setHandleError('');
  };

  const saveHandle = async () => {
    const val = handleDraft.trim().toLowerCase();
    if (!val || val === user?.username) {
      setEditingHandle(false);
      return;
    }
    setHandleSaving(true);
    setHandleError('');
    try {
      await apiFetchJson(`${API}/user/username/`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.accessToken ?? ''}`,
        },
        body: JSON.stringify({ username: val }),
      });
      setUser(u => u ? { ...u, username: val } : u);
      setEditingHandle(false);
      toast.success('Username updated');
    } catch (e: unknown) {
      setHandleError(getApiErrorMessage(e, 'Could not update username.'));
    } finally {
      setHandleSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-primary border-r-transparent" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3">
        <User className="h-16 w-16 text-muted-foreground" />
        <h2 className="text-xl font-semibold">User not found</h2>
        <p className="text-muted-foreground">The profile for this user could not be loaded.</p>
      </div>
    );
  }

  const expertise = user.area_of_expertise?.split(',').map(s => s.trim()).filter(Boolean) || [];
  const socials = Object.entries(user.social_links || {}).filter(([, v]) => v);
  const resolvedAvatar = user.profile_image || user.avatar_url || session?.user?.image || null;
  const avatarAlt =
    [user.first_name, user.last_name].filter(Boolean).join(' ').trim() || 'Profile photo';

  return (
    <>

      <input ref={imgRef} type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />

      <div className="space-y-6">
        <div className="flex flex-col lg:flex-row gap-6">
          {/* ──── Left column: profile card ──── */}
          <div className="w-full lg:w-[380px] shrink-0 space-y-4">
            <Card>
              <CardContent className="pt-6 space-y-5">
                {/* Avatar + name */}
                <div className="flex items-start gap-4">
                  <div className="relative group">
                    <div className="h-20 w-20 bg-muted flex items-center justify-center overflow-hidden">
                      {resolvedAvatar ? (
                        <Image
                          src={resolveMediaSrc(resolvedAvatar) ?? resolvedAvatar}
                          alt={avatarAlt}
                          width={80}
                          height={80}
                          className="h-full w-full object-cover"
                          sizes="80px"
                        />
                      ) : (
                        <User className="h-10 w-10 text-muted-foreground" />
                      )}
                    </div>
                    {isOwn && (
                      <button
                        onClick={() => imgRef.current?.click()}
                        className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
                      >
                        <Camera className="h-5 w-5 text-hero-foreground" />
                      </button>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h2 className="text-xl font-bold truncate">
                      {user.first_name} {user.middle_name && `${user.middle_name} `}{user.last_name}
                    </h2>

                    {editingHandle ? (
                      <div className="mt-0.5 space-y-1">
                        <div className="flex items-center gap-1">
                          <span className="text-sm text-muted-foreground select-none">@</span>
                          <input
                            ref={handleInputRef}
                            value={handleDraft}
                            onChange={e => setHandleDraft(e.target.value.replace(/\s/g, ''))}
                            onKeyDown={e => {
                              if (e.key === 'Enter') saveHandle();
                              if (e.key === 'Escape') cancelEditingHandle();
                            }}
                            maxLength={30}
                            className="h-6 w-full max-w-[180px] rounded border border-input bg-transparent px-1.5 text-sm outline-none focus:ring-1 focus:ring-ring"
                            disabled={handleSaving}
                          />
                          <button onClick={saveHandle} disabled={handleSaving} className="p-0.5 rounded hover:bg-muted text-success disabled:opacity-50">
                            {handleSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                          </button>
                          <button onClick={cancelEditingHandle} disabled={handleSaving} className="p-0.5 rounded hover:bg-muted text-muted-foreground disabled:opacity-50">
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        {handleError && <p className="text-xs text-destructive">{handleError}</p>}
                        <p className="text-[11px] text-muted-foreground">Letters, numbers, underscores, dashes. 3-30 chars.</p>
                      </div>
                    ) : (
                      <div className="group/handle flex items-center gap-1">
                        <p className="text-sm text-muted-foreground">@{user.username}</p>
                        {isOwn && (
                          <button onClick={startEditingHandle} className="p-0.5 rounded opacity-0 group-hover/handle:opacity-100 hover:bg-muted transition-opacity">
                            <Pencil className="h-3 w-3 text-muted-foreground" />
                          </button>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-2 mt-1">
                      <Award className="h-4 w-4 text-warning" />
                      <span className="text-sm font-medium">Score: {user.score || 0}</span>
                    </div>
                  </div>
                </div>

                {/* Email — full address only for the signed-in owner (not shown publicly) */}
                {isOwn && user.email ? (
                  <div className="flex items-center justify-between p-2.5 bg-muted/50">
                    <a href={`mailto:${user.email}`} className="flex items-center gap-2 min-w-0 flex-1">
                      <Mail className="h-4 w-4 shrink-0" />
                      <span className="text-sm truncate">{user.email}</span>
                    </a>
                    <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={copyEmail}>
                      {emailCopied ? <CheckCheck className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                    </Button>
                  </div>
                ) : null}

                {/* Bio */}
                {user.biography && (
                  <div>
                    <h4 className="text-xs font-semibold uppercase text-muted-foreground mb-1">Bio</h4>
                    <p className="text-sm leading-relaxed">{user.biography}</p>
                  </div>
                )}

                {/* Expertise */}
                {expertise.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold uppercase text-muted-foreground mb-1.5">Expertise</h4>
                    <div className="flex flex-wrap gap-1.5">
                      {expertise.map((e, i) => (
                        <Badge key={i} variant="secondary" className="text-xs">{e}</Badge>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick info */}
                <div className="space-y-2 text-sm">
                  {user.country && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <MapPin className="h-4 w-4" /> {user.country}
                    </div>
                  )}
                  {user.organization && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Building className="h-4 w-4" /> {user.organization}
                    </div>
                  )}
                  {user.position && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Shield className="h-4 w-4" /> {user.position}
                    </div>
                  )}
                  {user.university_school && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <GraduationCap className="h-4 w-4" /> {user.university_school}
                    </div>
                  )}
                  {user.member_since && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Calendar className="h-4 w-4" /> Joined {user.member_since}
                    </div>
                  )}
                </div>

                {/* Social links */}
                {(socials.length > 0 || user.website_link) && (
                  <>
                    <Separator />
                    <div className="space-y-1.5">
                      {user.website_link && (() => {
                        const w = user.website_link!.trim();
                        const whref =
                          tryNormalizeExistingUrlOrDomain(w) ||
                          (w.includes('.') && !w.includes(' ')
                            ? `https://${w.replace(/^\/+/, '')}`
                            : w);
                        if (!whref) return null;
                        return (
                        <a href={whref} target="_blank" rel="noopener noreferrer"
                          className="flex items-center gap-2 p-1.5 rounded hover:bg-muted/50 text-sm">
                          <Globe className="h-4 w-4" /> Website <ExternalLink className="h-3 w-3 ml-auto text-muted-foreground" />
                        </a>
                        );
                      })()}
                      {socials.map(([platform, url]) => {
                        const Icon = SOCIAL_ICONS[platform] || Globe;
                        const href = socialProfileUrl(platform as SocialPlatform, url);
                        if (!href) return null;
                        return (
                          <a key={platform} href={href} target="_blank" rel="noopener noreferrer"
                            className="flex items-center gap-2 p-1.5 rounded hover:bg-muted/50 text-sm capitalize">
                            <Icon className="h-4 w-4" /> {platform}
                            <ExternalLink className="h-3 w-3 ml-auto text-muted-foreground" />
                          </a>
                        );
                      })}
                    </div>
                  </>
                )}

                {/* Edit button */}
                {isOwn && (
                  <>
                    <Separator />
                    <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
                      <DialogTrigger asChild>
                        <Button className="w-full gap-2"><Edit3 className="h-4 w-4" /> Edit Profile</Button>
                      </DialogTrigger>
                      <DialogContent className="field-scope sm:max-w-[560px] max-h-[90vh] overflow-y-auto">
                        <DialogHeader>
                          <DialogTitle>Edit Profile</DialogTitle>
                          <DialogDescription>Update your public profile information.</DialogDescription>
                        </DialogHeader>
                        <form onSubmit={handleSave} className="grid gap-4 py-4">
                          <div className="grid grid-cols-2 gap-3">
                            <div className="grid gap-1.5">
                              <Label htmlFor="first_name">First Name</Label>
                              <Input id="first_name" name="first_name" value={form.first_name} onChange={handleChange} required />
                            </div>
                            <div className="grid gap-1.5">
                              <Label htmlFor="last_name">Last Name</Label>
                              <Input id="last_name" name="last_name" value={form.last_name} onChange={handleChange} required />
                            </div>
                          </div>
                          <div className="grid gap-1.5">
                            <Label htmlFor="middle_name">Middle Name</Label>
                            <Input id="middle_name" name="middle_name" value={form.middle_name} onChange={handleChange} />
                          </div>
                          <div className="grid gap-1.5">
                            <Label htmlFor="biography">Biography</Label>
                            <Textarea id="biography" name="biography" value={form.biography} onChange={handleChange} rows={3} />
                          </div>
                          <div className="grid gap-1.5">
                            <Label htmlFor="area_of_expertise">Expertise (comma separated)</Label>
                            <Input id="area_of_expertise" name="area_of_expertise" value={form.area_of_expertise} onChange={handleChange} />
                          </div>
                          <div className="grid grid-cols-2 gap-3">
                            <div className="grid gap-1.5">
                              <Label htmlFor="country">Country</Label>
                              <Input id="country" name="country" value={form.country} onChange={handleChange} />
                            </div>
                            <div className="grid gap-1.5">
                              <Label htmlFor="organization">Organization</Label>
                              <Input id="organization" name="organization" value={form.organization} onChange={handleChange} />
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-3">
                            <div className="grid gap-1.5">
                              <Label htmlFor="position">Position</Label>
                              <Input id="position" name="position" value={form.position} onChange={handleChange} />
                            </div>
                            <div className="grid gap-1.5">
                              <Label htmlFor="university_school">University / School</Label>
                              <Input id="university_school" name="university_school" value={form.university_school} onChange={handleChange} />
                            </div>
                          </div>
                          <div className="grid gap-1.5">
                            <Label htmlFor="website_link">Website</Label>
                            <Input id="website_link" name="website_link" value={form.website_link} onChange={handleChange} />
                          </div>

                          <Separator />
                          <h4 className="font-medium">Social Links</h4>
                          {(['twitter', 'linkedin', 'github', 'facebook', 'instagram'] as const).map(s => {
                            const Icon = SOCIAL_ICONS[s] || Globe;
                            return (
                              <div key={s} className="grid gap-1.5">
                                <Label htmlFor={s} className="flex items-center gap-2 capitalize"><Icon className="h-4 w-4" /> {s}</Label>
                                <Input
                                  id={s}
                                  name={s}
                                  value={(form as any)[s]}
                                  onChange={handleChange}
                                  placeholder="URL, https://…, or @handle"
                                />
                              </div>
                            );
                          })}

                          <div className="flex justify-end gap-3 mt-4">
                            <Button type="button" variant="outline" onClick={() => setIsEditOpen(false)} disabled={updating}>Cancel</Button>
                            <Button type="submit" disabled={updating}>{updating ? 'Saving…' : 'Save Changes'}</Button>
                          </div>
                        </form>
                      </DialogContent>
                    </Dialog>
                  </>
                )}
              </CardContent>
            </Card>

            {/* Organizations card */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Building className="h-4 w-4" /> Organizations
                </CardTitle>
              </CardHeader>
              <CardContent>
                {user.organizations && user.organizations.length > 0 ? (
                  <div className="space-y-2">
                    {user.organizations.map(org => (
                      <div key={org.id} className="flex items-center gap-3 p-2 hover:bg-muted/50">
                        <div className="h-9 w-9 rounded bg-muted flex items-center justify-center text-xs font-bold">
                          {org.short_name?.[0] || org.name[0]}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate">{org.name}</p>
                          <p className="text-xs text-muted-foreground capitalize">{org.role}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-4">
                    <Building className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
                    <p className="text-sm text-muted-foreground">No organizations</p>
                    {isOwn && (
                      <Button variant="outline" size="sm" className="mt-2 gap-1"
                        onClick={() => router.push('/community/organizations')}>
                        <Plus className="h-3 w-3" /> Browse Orgs
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* ──── Right column: tabs ──── */}
          <div className="flex-1 min-w-0">
            <Card>
              <CardContent className="pt-6">
                <Tabs id="profile-tabs" value={tab} onValueChange={(next) => view.setFilters({ tab: next })}>
                  <TabsList className="mb-4 h-auto max-w-full flex-wrap justify-start">
                    <TabsTrigger value="contributions" className="gap-1.5">
                      <FileText className="h-4 w-4" /> Contributions
                    </TabsTrigger>
                    <TabsTrigger value="reviews" className="gap-1.5">
                      <Shield className="h-4 w-4" /> Reviews
                    </TabsTrigger>
                    <TabsTrigger value="comments" className="gap-1.5">
                      <MessageSquare className="h-4 w-4" /> Comments
                    </TabsTrigger>
                    <TabsTrigger value="activity" className="gap-1.5">
                      <ClipboardList className="h-4 w-4" /> Activity
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="contributions">
                    {contributions.error == null && contributions.rows === null ? (
                      <ListSkeleton />
                    ) : contributions.error == null && contributions.rows?.length ? (
                      <div className="space-y-2">
                        {contributions.rows.map(c => (
                          <div key={c.entity_id} className="flex items-start gap-3 p-3 bg-muted/30">
                            <div className="flex-1 min-w-0">
                              <Link
                                href={`/knowledge/entity/view/${c.entity_id}`}
                                className="text-sm font-medium hover:underline"
                              >
                                {c.name}
                              </Link>
                              <div className="flex flex-wrap gap-1.5 mt-1">
                                <Badge variant="outline" className="text-xs">{c.category}</Badge>
                                <Badge variant="secondary" className="text-xs capitalize">
                                  {c.status.replace(/_/g, ' ')}
                                </Badge>
                              </div>
                            </div>
                            <span className="text-xs text-muted-foreground whitespace-nowrap">
                              {relTime(locale, c.created_at)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <TabState
                        error={contributions.error == null ? undefined : getApiErrorMessage(contributions.error, 'Contributions could not be loaded.')}
                        onRetry={() => void contributions.reload()}
                        label="contributions"
                      />
                    )}
                    <ListPager
                      page={contributionList.page}
                      pageSize={contributionList.pageSize}
                      total={contributions.total}
                      onPage={contributionList.setPage}
                      onPageSize={contributionList.setPageSize}
                      listId="profile-tabs"
                      busy={contributions.loading}
                    />
                  </TabsContent>

                  <TabsContent value="reviews">
                    {reviewDecisions.error == null && reviewDecisions.rows === null ? (
                      <ListSkeleton />
                    ) : reviewDecisions.error == null && reviewDecisions.rows?.length ? (
                      <div className="space-y-2">
                        {reviewDecisions.rows.map(r => (
                          <div key={r.id} className="flex items-start gap-3 p-3 bg-muted/30">
                            <div className="flex-1 min-w-0">
                              <Link
                                href={`/knowledge/entity/view/${r.entity_id}`}
                                className="text-sm font-medium hover:underline"
                              >
                                {r.entity_name || 'Unnamed record'}
                              </Link>
                              <p className="text-xs text-muted-foreground mt-0.5">
                                {VERDICT_LABEL[r.verdict] || r.verdict.replace(/_/g, ' ')}
                              </p>
                            </div>
                            <span className="text-xs text-muted-foreground whitespace-nowrap">
                              {relTime(locale, r.created_at)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <TabState
                        error={reviewDecisions.error == null ? undefined : getApiErrorMessage(reviewDecisions.error, 'Reviews could not be loaded.')}
                        onRetry={() => void reviewDecisions.reload()}
                        label="reviews"
                      />
                    )}
                    <ListPager
                      page={reviewList.page}
                      pageSize={reviewList.pageSize}
                      total={reviewDecisions.total}
                      onPage={reviewList.setPage}
                      onPageSize={reviewList.setPageSize}
                      listId="profile-tabs"
                      busy={reviewDecisions.loading}
                    />
                  </TabsContent>

                  <TabsContent value="comments">
                    {profileComments.error == null && profileComments.rows === null ? (
                      <ListSkeleton />
                    ) : profileComments.error == null && profileComments.rows?.length ? (
                      <div className="space-y-3">
                        {profileComments.rows.map(c => (
                          <div key={c.comment_id} className="flex items-start gap-3 p-3 bg-muted/30">
                            <div className="flex-1 min-w-0">
                              <Link
                                href={`/knowledge/entity/view/${c.entity_id}`}
                                className="text-sm font-medium hover:underline block"
                              >
                                {c.entity_name || 'Unnamed record'}
                              </Link>
                              <p className="text-sm text-muted-foreground mt-1 line-clamp-4">{c.comment}</p>
                            </div>
                            <span className="text-xs text-muted-foreground whitespace-nowrap">
                              {relTime(locale, c.created_at)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <TabState
                        error={profileComments.error == null ? undefined : getApiErrorMessage(profileComments.error, 'Comments could not be loaded.')}
                        onRetry={() => void profileComments.reload()}
                        label="comments"
                      />
                    )}
                    <ListPager
                      page={commentList.page}
                      pageSize={commentList.pageSize}
                      total={profileComments.total}
                      onPage={commentList.setPage}
                      onPageSize={commentList.setPageSize}
                      listId="profile-tabs"
                      busy={profileComments.loading}
                    />
                  </TabsContent>

                  <TabsContent value="activity">
                    {activities.error == null && activities.rows === null ? (
                      <ListSkeleton />
                    ) : activities.error == null && activities.rows?.length ? (
                      <div className="space-y-3">
                        {activities.rows.map(a => (
                          <div key={a.activity_id} className="flex items-start gap-3 p-3 bg-muted/30">
                            <Badge variant="secondary" className="text-xs mt-0.5 shrink-0 max-w-[8rem] truncate" title={a.activity_type}>
                              {a.kind === 'dataset'
                                ? a.dataset_status_label ?? 'Dataset'
                                : ACTIVITY_TYPE_LABEL[a.activity_type] || a.activity_type}
                            </Badge>
                            <div className="flex-1 min-w-0">
                              {a.kind === 'dataset' && a.submission_id ? (
                                <Link
                                  href={isOwn ? `/contribute/dataset/${a.submission_id}` : `/moderation/${a.submission_id}`}
                                  className="text-sm font-medium hover:underline"
                                >
                                  Dataset: {a.entity_name || 'Untitled dataset'}
                                </Link>
                              ) : a.entity_id ? (
                                <Link
                                  href={`/knowledge/entity/view/${a.entity_id}`}
                                  className="text-sm font-medium hover:underline"
                                >
                                  {a.entity_name || 'Unnamed record'}
                                </Link>
                              ) : (
                                <p className="text-sm font-medium">
                                  {a.entity_name || 'Unnamed record'}
                                </p>
                              )}
                              {a.comment && (
                                <p className="text-xs text-muted-foreground mt-0.5">{a.comment}</p>
                              )}
                            </div>
                            <span className="text-xs text-muted-foreground whitespace-nowrap">
                              {relTime(locale, a.created_at)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <TabState
                        error={activities.error == null ? undefined : getApiErrorMessage(activities.error, 'Activity could not be loaded.')}
                        onRetry={() => void activities.reload()}
                        label="activity"
                      />
                    )}
                    <ListPager
                      page={activityList.page}
                      pageSize={activityList.pageSize}
                      total={activities.total}
                      onPage={activityList.setPage}
                      onPageSize={activityList.setPageSize}
                      listId="profile-tabs"
                      busy={activities.loading}
                    />
                  </TabsContent>
                </Tabs>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}

/** A tab's empty state, or its load error with a retry (never an error shown as "nothing here"). */
function TabState({ error, onRetry, label }: { error?: string; onRetry: () => void; label: string }) {
  if (!error) return <EmptyTab label={label} />;
  return (
    <div role="alert" className="flex flex-col items-center gap-3 border border-destructive/40 px-4 py-10 text-center">
      <p className="text-sm text-destructive">{error}</p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

function EmptyTab({ label }: { label: string }) {
  return (
    <div className="text-center py-12">
      <ClipboardList className="h-10 w-10 mx-auto mb-3 text-muted-foreground" />
      <h3 className="font-medium mb-1">No {label} yet</h3>
      <p className="text-sm text-muted-foreground">
        {label.charAt(0).toUpperCase() + label.slice(1)} for this user will appear here.
      </p>
    </div>
  );
}
