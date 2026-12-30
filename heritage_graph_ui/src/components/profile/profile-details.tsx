"use client";

import {
  Building,
  Calendar,
  ExternalLink,
  Facebook,
  Github,
  Globe,
  GraduationCap,
  Instagram,
  Linkedin,
  MapPin,
  Plus,
  Shield,
  Twitter,
} from "lucide-react";
import { useRouter } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  socialProfileUrl,
  tryNormalizeExistingUrlOrDomain,
  type SocialPlatform,
} from "@/lib/social-profile-urls";

export interface OrgMembership {
  id: string;
  name: string;
  short_name: string;
  role: string;
  logo: string | null;
}

/** The public profile, as /data/api/user/ returns it. */
export interface UserData {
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
}

export const SOCIAL_ICONS: Record<string, typeof Twitter> = {
  twitter: Twitter,
  linkedin: Linkedin,
  github: Github,
  facebook: Facebook,
  instagram: Instagram,
};

/** What a person says about themselves. Shared by the public profile and the admin view. */
export function ProfileDetails({ user }: { user: UserData }) {
  const expertise = user.area_of_expertise?.split(",").map((s) => s.trim()).filter(Boolean) || [];
  const socials = Object.entries(user.social_links || {}).filter(([, v]) => v);

  return (
    <>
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
    </>
  );
}

export function ProfileOrganizations({
  organizations,
  isOwn = false,
}: {
  organizations?: OrgMembership[];
  isOwn?: boolean;
}) {
  const router = useRouter();
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Building className="h-4 w-4" /> Organizations
        </CardTitle>
      </CardHeader>
      <CardContent>
        {organizations && organizations.length > 0 ? (
          <div className="space-y-2">
            {organizations.map(org => (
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
  );
}
