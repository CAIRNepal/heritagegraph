'use client';

import { getPublicApiUrl } from '@/lib/api-base';
import React, { useCallback, useState, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { useSession } from 'next-auth/react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';
import { Building2, Globe, MapPin, Users, Plus, LogIn, LogOut, CheckCircle2, Crown } from 'lucide-react';
import Image from 'next/image';
import { motion } from 'framer-motion';
import { IconSparkles } from '@tabler/icons-react';
import { fadeInUp, staggerContainer, glassCard } from '@/lib/design';
import { ListPager } from '@/components/list-pager';
import { ListError, ListNoMatches, ListSkeleton } from '@/components/list-states';
import { useListState } from '@/hooks/use-list-state';
import { toListPage, usePagedList } from '@/hooks/use-paged-list';
import { limitOffsetSearchParams } from '@/lib/drf-pagination';
import { ListSearch } from '@/components/list-controls';
import { resolveMediaSrc } from '@/lib/resolve-media-src';
import { apiFetch, apiFetchJson, getApiErrorMessage } from '@/lib/api-client';

type CustomSession = { accessToken?: string; user?: { username?: string; name?: string | null; email?: string | null } };
type Organization = {
  id: string; name: string; short_name: string; description: string; logo: string | null;
  website: string; country: string; focus_areas: string[]; is_verified: boolean;
  owner_username: string; member_count: number; created_at: string;
};

const API = getPublicApiUrl();

export default function OrganizationsPage() {
  const { data: sessionData } = useSession();
  const session = sessionData as CustomSession | null;

  const [myOrgs, setMyOrgs] = useState<string[]>([]);
  const t = useTranslations('list');
  const { page, pageSize, filters, setPage, setPageSize, setFilters } = useListState({
    pageSize: 24,
    pageSizes: [12, 24, 48, 96],
    filters: { search: '' },
  });
  const { search } = filters;
  const loadOrgs = useCallback(
    async () =>
      toListPage(
        await apiFetchJson<{ results?: Organization[]; count?: number } | Organization[]>(
          `${API}/data/api/organizations/?${limitOffsetSearchParams(page, pageSize, { search })}`,
          { headers: { Accept: 'application/json' } },
        ),
      ),
    [page, pageSize, search],
  );
  const { rows: orgs, total, loading, error, reload, setRows: setOrgs } = usePagedList(loadOrgs);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);

  const [form, setForm] = useState({ name: '', short_name: '', description: '', website: '', country: '', focus_areas: '' });

  const authHeaders = (): HeadersInit => ({
    Authorization: `Bearer ${session?.accessToken ?? ''}`,
    Accept: 'application/json',
  });

  useEffect(() => {
    if (!session?.accessToken) return;
    (async () => {
      try {
        const data = await apiFetchJson<{ results?: Organization[] } | Organization[]>(
          `${API}/data/api/organizations/my_organizations/`,
          { headers: authHeaders() }
        );
        const list = Array.isArray(data) ? data : data.results || [];
        setMyOrgs(list.map((o: Organization) => o.id));
      } catch { /* non-critical */ }
    })();
  }, [session?.accessToken]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm(f => ({ ...f, [e.target.name]: e.target.value }));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setCreating(true);
    try {
      const body = {
        name: form.name, short_name: form.short_name || form.name.substring(0, 10),
        description: form.description, website: form.website || undefined, country: form.country || undefined,
        focus_areas: form.focus_areas ? form.focus_areas.split(',').map(s => s.trim()).filter(Boolean) : [],
      };
      const created = await apiFetchJson<Organization>(`${API}/data/api/organizations/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(authHeaders() as Record<string, string>) },
        body: JSON.stringify(body),
      });
      void reload(); setMyOrgs(prev => [...prev, created.id]);
      setForm({ name: '', short_name: '', description: '', website: '', country: '', focus_areas: '' });
      setIsCreateOpen(false); toast.success(`${created.name} created!`);
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Could not create this organization.'));
    } finally { setCreating(false); }
  };

  const handleJoin = async (orgId: string) => {
    setJoiningId(orgId);
    try {
      await apiFetch(`${API}/data/api/organizations/${orgId}/join/`, {
        method: 'POST',
        headers: authHeaders() as Record<string, string>,
      });
      setMyOrgs(prev => [...prev, orgId]);
      setOrgs(prev => prev && prev.map(o => o.id === orgId ? { ...o, member_count: o.member_count + 1 } : o));
      toast.success('Joined organization!');
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Could not join this organization.'));
    } finally { setJoiningId(null); }
  };

  const handleLeave = async (orgId: string) => {
    setJoiningId(orgId);
    try {
      await apiFetch(`${API}/data/api/organizations/${orgId}/leave/`, {
        method: 'POST',
        headers: authHeaders() as Record<string, string>,
      });
      setMyOrgs(prev => prev.filter(id => id !== orgId));
      setOrgs(prev => prev && prev.map(o => o.id === orgId ? { ...o, member_count: Math.max(0, o.member_count - 1) } : o));
      toast.success('Left organization');
    } catch (err: unknown) {
      toast.error(getApiErrorMessage(err, 'Could not leave this organization.'));
    } finally { setJoiningId(null); }
  };

  return (
    <>

      <div className="space-y-6">
        {/* Hero Header */}
        <motion.div initial="hidden" animate="show" variants={staggerContainer} className={`relative overflow-hidden ${glassCard} p-8`}>
          <div className="absolute inset-0 bg-gradient-to-br from-hero-from via-hero-to to-hero-to opacity-95" />
          <motion.div variants={fadeInUp} className="relative z-10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 px-4 py-2 bg-hero-foreground/20 border border-hero-foreground/30 text-sm font-medium text-hero-foreground">
                <IconSparkles className="w-4 h-4" /> Community
              </div>
              <h1 className="text-3xl font-black text-hero-foreground">
                <span className="text-hero-foreground/90">Organizations</span>
              </h1>
              <p className="text-hero-foreground/90 max-w-lg">Browse and join organizations contributing to cultural heritage preservation.</p>
            </div>
            {session?.accessToken && (
              <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
                <DialogTrigger asChild>
                  <Button className="bg-hero-foreground/20 border border-hero-foreground/30 text-hero-foreground hover:bg-hero-foreground/30 gap-2">
                    <Plus className="h-4 w-4" /> New Organization
                  </Button>
                </DialogTrigger>
                <DialogContent className="field-scope sm:max-w-[520px]">
                  <DialogHeader>
                    <DialogTitle>Create Organization</DialogTitle>
                    <DialogDescription>Start a new organization to coordinate heritage research.</DialogDescription>
                  </DialogHeader>
                  <form onSubmit={handleCreate} className="grid gap-4 py-4">
                    <div className="grid gap-1.5">
                      <Label htmlFor="name">Name *</Label>
                      <Input id="name" name="name" value={form.name} onChange={handleChange} required placeholder="e.g. Nepal Heritage Foundation" />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="short_name">Short Name</Label>
                      <Input id="short_name" name="short_name" value={form.short_name} onChange={handleChange} placeholder="e.g. NHF" />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="description">Description</Label>
                      <Textarea id="description" name="description" value={form.description} onChange={handleChange} rows={3} placeholder="What does your organization do?" />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="grid gap-1.5"><Label htmlFor="country">Country</Label><Input id="country" name="country" value={form.country} onChange={handleChange} placeholder="e.g. Nepal" /></div>
                      <div className="grid gap-1.5"><Label htmlFor="website">Website</Label><Input id="website" name="website" value={form.website} onChange={handleChange} placeholder="https://..." /></div>
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="focus_areas">Focus Areas (comma separated)</Label>
                      <Input id="focus_areas" name="focus_areas" value={form.focus_areas} onChange={handleChange} placeholder="Archaeology, Temples, Languages" />
                    </div>
                    <div className="flex justify-end gap-3 mt-2">
                      <Button type="button" variant="outline" onClick={() => setIsCreateOpen(false)} disabled={creating}>Cancel</Button>
                      <Button type="submit" disabled={creating} className="bg-primary text-primary-foreground">{creating ? 'Creating…' : 'Create'}</Button>
                    </div>
                  </form>
                </DialogContent>
              </Dialog>
            )}
          </motion.div>
        </motion.div>

        {/* Search */}
        <motion.div initial="hidden" animate="show" variants={fadeInUp}>
          <div className={`${glassCard} p-4`}>
            <ListSearch
              value={search}
              onChange={(value) => setFilters({ search: value })}
              label={t('searchOrganizations')}
              className="sm:max-w-md"
            />
          </div>
        </motion.div>

        {/* Grid */}
        {error ? (
          <ListError
            message={getApiErrorMessage(error, 'Could not load organizations.')}
            onRetry={() => void reload()}
          />
        ) : orgs === null ? (
          <ListSkeleton rows={6} />
        ) : orgs.length === 0 && search ? (
          <ListNoMatches onClear={() => setFilters({ search: '' })} />
        ) : orgs.length === 0 ? (
          <motion.div initial="hidden" animate="show" variants={fadeInUp} className={`${glassCard} text-center py-20`}>
            <Building2 className="h-14 w-14 mx-auto mb-3 text-primary" />
            <h3 className="text-lg font-medium mb-1 text-primary dark:text-primary">No organizations found</h3>
            <p className="text-sm text-primary dark:text-primary">Be the first to create one!</p>
          </motion.div>
        ) : (
          <motion.div id="organization-list" initial="hidden" animate="show" variants={staggerContainer} className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {orgs.map(org => {
              const isMember = myOrgs.includes(org.id);
              const isOwner = org.owner_username === session?.user?.username;
              return (
                <motion.div key={org.id} variants={fadeInUp}>
                  <div className={`${glassCard} flex flex-col h-full transition-all duration-300 group`}>
                    <div className="p-5 pb-3">
                      <div className="flex items-start gap-3">
                        <div className="h-12 w-12 bg-gradient-to-br from-hero-from to-hero-to flex items-center justify-center shrink-0">
                          {org.logo ? (
                            <Image
                              src={resolveMediaSrc(org.logo) ?? org.logo}
                              alt=""
                              width={48}
                              height={48}
                              className="h-full w-full object-cover"
                              sizes="48px"
                            />
                          ) : (
                            <span className="text-lg font-bold text-hero-foreground">{org.short_name?.[0] || org.name[0]}</span>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <h3 className="text-base font-bold truncate text-primary dark:text-primary group-hover:text-primary transition-all duration-300">{org.name}</h3>
                            {org.is_verified && <CheckCircle2 className="h-4 w-4 text-primary shrink-0" />}
                          </div>
                          <p className="text-xs text-primary dark:text-primary">
                            {org.short_name && <span className="font-mono">{org.short_name}</span>}
                            {org.short_name && org.country && <span> · </span>}
                            {org.country && <span className="inline-flex items-center gap-0.5"><MapPin className="h-3 w-3" />{org.country}</span>}
                          </p>
                        </div>
                      </div>
                    </div>
                    <div className="px-5 flex-1 flex flex-col gap-3">
                      {org.description && <p className="text-sm text-primary dark:text-primary line-clamp-3">{org.description}</p>}
                      {org.focus_areas && org.focus_areas.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {org.focus_areas.slice(0, 4).map((a, i) => (
                            <Badge key={i} variant="secondary" className="text-xs bg-primary/10 dark:bg-primary/10 text-primary dark:text-primary">{a}</Badge>
                          ))}
                          {org.focus_areas.length > 4 && <Badge variant="outline" className="text-xs border-primary/30">+{org.focus_areas.length - 4}</Badge>}
                        </div>
                      )}
                      <div className="mt-auto pt-3">
                        <Separator className="mb-3 bg-primary/10" />
                        <div className="flex items-center justify-between pb-5">
                          <div className="flex items-center gap-4 text-xs text-primary dark:text-primary">
                            <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" /> {org.member_count} member{org.member_count !== 1 ? 's' : ''}</span>
                            {org.website && (
                              <a href={org.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-primary dark:hover:text-primary">
                                <Globe className="h-3.5 w-3.5" /> Website
                              </a>
                            )}
                          </div>
                          {session?.accessToken && (
                            <div>
                              {isOwner ? (
                                <Badge variant="outline" className="gap-1 text-xs border-primary/30 text-primary"><Crown className="h-3 w-3" /> Owner</Badge>
                              ) : isMember ? (
                                <Button variant="outline" size="sm" className="h-7 text-xs gap-1 border-primary/30 text-primary"
                                  disabled={joiningId === org.id} onClick={() => handleLeave(org.id)}>
                                  <LogOut className="h-3 w-3" /> Leave
                                </Button>
                              ) : (
                                <Button size="sm" className="h-7 text-xs gap-1 bg-primary text-primary-foreground"
                                  disabled={joiningId === org.id} onClick={() => handleJoin(org.id)}>
                                  <LogIn className="h-3 w-3" /> Join
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        )}
        <ListPager
          page={page}
          pageSize={pageSize}
          total={total}
          onPage={setPage}
          pageSizes={[12, 24, 48, 96]}
          onPageSize={setPageSize}
          listId="organization-list"
          busy={loading}
        />
      </div>
    </>
  );
}
