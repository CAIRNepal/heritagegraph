'use client';

import { getPublicApiUrl } from '@/lib/api-base';
import React, { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import { useParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { resolveMediaSrc } from '@/lib/resolve-media-src';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';

import { apiFetch, apiFetchJson, getApiErrorMessage } from '@/lib/api-client';
import { normalizeSocialLinksForSave } from '@/lib/social-profile-urls';
import { ProfileDetails, ProfileOrganizations, SOCIAL_ICONS, type UserData } from '@/components/profile/profile-details';
import { ProfileTabs } from '@/components/profile/profile-tabs';
import { StaffShortcuts } from '@/components/platform-admin/staff-shortcuts';
import { Mail, Edit3, User, Globe, Copy, CheckCheck, Award, Camera, Pencil, Check, X, Loader2 } from 'lucide-react';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */
type CustomSession = {
  accessToken?: string;
  user?: { username?: string; slug?: string | null; name?: string | null; email?: string | null; image?: string | null };
};

const API = getPublicApiUrl();

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */
export default function UserProfilePage() {
  const params = useParams();
  const slug = params.slug as string;
  const { data: sessionData } = useSession();
  const session = sessionData as CustomSession | null;

  const [user, setUser] = useState<UserData | null>(null);
  // The session's username can be missing or an email address (dev sign-in), so ask the API.
  const [myId, setMyId] = useState<string | null>(null);
  const isOwn =
    session?.user?.slug === slug ||
    session?.user?.username === slug ||
    (myId !== null && myId === user?.user_id);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [emailCopied, setEmailCopied] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [resolvedSlug, setResolvedSlug] = useState<string>(slug);
  const imgRef = useRef<HTMLInputElement>(null);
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

  const accessToken = session?.accessToken;
  useEffect(() => {
    if (!accessToken) {
      setMyId(null);
      return;
    }
    const controller = new AbortController();
    apiFetchJson<UserData>(`${API}/data/api/user/me/`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
      signal: controller.signal,
    })
      .then((me) => setMyId(me.user_id ?? null))
      .catch(() => {
        // The profile stays readable; only the owner's controls are missing.
      });
    return () => controller.abort();
  }, [accessToken]);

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

  const resolvedAvatar = user.profile_image || user.avatar_url || (isOwn ? session?.user?.image : null) || null;
  const avatarAlt =
    [user.first_name, user.last_name].filter(Boolean).join(' ').trim() || 'Profile photo';

  return (
    <>

      <input ref={imgRef} type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />

      <div className="space-y-6">
        {/* A curator or admin on their own profile gets buttons to the pages they work in. */}
        {isOwn ? <StaffShortcuts /> : null}
        <div className="flex flex-col lg:flex-row gap-6">
          {/* ──── Left column: profile card ──── */}
          <div className="w-full lg:w-[380px] shrink-0 space-y-4">
            <Card>
              <CardContent className="space-y-5">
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
                      {[user.first_name, user.middle_name, user.last_name].filter(Boolean).join(' ') || user.username}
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

                <ProfileDetails user={user} />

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

            <ProfileOrganizations organizations={user.organizations} isOwn={isOwn} />
          </div>

          {/* ──── Right column: tabs ──── */}
          <div className="flex-1 min-w-0">
            <Card>
              <CardContent>
                {user.user_id ? (
                  <ProfileTabs
                    userId={user.user_id}
                    username={user.username}
                    displayName={[user.first_name, user.last_name].filter(Boolean).join(' ')}
                    accessToken={session?.accessToken}
                    isOwn={isOwn}
                  />
                ) : null}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}
