'use client';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

export type TierType = 'apprentice' | 'scholar' | 'curator' | 'archivist' | 'grandkeeper';

/* ── Tier configuration with ring colors ──
 * Every tier has its own fill/ring token pair (bronze, success, silver, hero,
 * gold). Colour is not the only cue: the tier glyph is drawn as a corner badge
 * and the tier name is exposed as the title. */
export const tierConfig: Record<TierType, {
  name: string;
  icon: string;
  ringClass: string;
  fillClass: string;
}> = {
  apprentice: {
    name: 'Apprentice',
    icon: '🕯️',
    ringClass: 'ring-medal-bronze',
    fillClass: 'bg-medal-bronze-soft text-medal-bronze-on-soft',
  },
  scholar: {
    name: 'Scholar',
    icon: '📚',
    ringClass: 'ring-success',
    fillClass: 'bg-success text-success-foreground',
  },
  curator: {
    name: 'Curator',
    icon: '🏛️',
    ringClass: 'ring-medal-silver',
    fillClass: 'bg-medal-silver-soft text-medal-silver-on-soft',
  },
  archivist: {
    name: 'Archivist',
    icon: '📦',
    ringClass: 'ring-hero-to',
    fillClass: 'bg-hero-to text-hero-foreground',
  },
  grandkeeper: {
    name: 'Grand Keeper',
    icon: '👑',
    ringClass: 'ring-medal-gold',
    fillClass: 'bg-medal-gold-soft text-medal-gold-on-soft',
  },
};

/* ── Helper to get tier from icon ── */
export function getTierFromIcon(icon: string): TierType {
  switch (icon) {
    case '👑': return 'grandkeeper';
    case '📦': return 'archivist';
    case '🏛️': return 'curator';
    case '📚': return 'scholar';
    default: return 'apprentice';
  }
}

/* ── Helper to get tier from name ── */
export function getTierFromName(name: string): TierType {
  const normalized = name.toLowerCase().replace(/\s+/g, '');
  if (normalized.includes('grandkeeper') || normalized.includes('keeper')) return 'grandkeeper';
  if (normalized.includes('archivist')) return 'archivist';
  if (normalized.includes('curator')) return 'curator';
  if (normalized.includes('scholar')) return 'scholar';
  return 'apprentice';
}

interface RankAvatarProps {
  src?: string | null;
  name?: string;
  tier: TierType;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const sizeClasses = {
  sm: 'h-8 w-8',
  md: 'h-10 w-10',
  lg: 'h-14 w-14',
  xl: 'h-20 w-20',
};

const ringWidthClasses = {
  sm: 'ring-2',
  md: 'ring-2',
  lg: 'ring-[3px]',
  xl: 'ring-4',
};

const textSizeClasses = {
  sm: 'text-xs',
  md: 'text-sm',
  lg: 'text-lg',
  xl: 'text-2xl',
};

export function RankAvatar({ 
  src, 
  name = '', 
  tier, 
  size = 'md',
  className 
}: RankAvatarProps) {
  const config = tierConfig[tier];
  const initials = name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2) || '?';

  return (
    <div
      title={config.name}
      className={cn(
        'relative rounded-full',
        className
      )}
    >
      {/* Tier-coloured ring for higher tiers */}
      {tier !== 'apprentice' && (
        <div className={cn(
          'absolute inset-0 rounded-full opacity-90',
          config.fillClass,
          size === 'sm' && '-m-0.5',
          size === 'md' && '-m-0.5',
          size === 'lg' && '-m-1',
          size === 'xl' && '-m-1',
        )} />
      )}
      <Avatar className={cn(
        sizeClasses[size],
        ringWidthClasses[size],
        'ring-offset-2 ring-offset-background',
        config.ringClass,
        'relative z-10',
      )}>
        {src && <AvatarImage src={src} alt={name} />}
        <AvatarFallback className={cn(
          'font-bold',
          config.fillClass,
          textSizeClasses[size],
        )}>
          {initials}
        </AvatarFallback>
      </Avatar>
      {size !== 'sm' && (
        <span
          aria-hidden="true"
          className="absolute -bottom-1 -right-1 z-20 flex size-4 items-center justify-center rounded-full border border-border bg-card text-[10px] leading-none"
        >
          {config.icon}
        </span>
      )}
    </div>
  );
}

/* ── Simpler version without gradient background, just colored ring ── */
interface SimpleRankAvatarProps {
  src?: string | null;
  name?: string;
  tier: TierType;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

export function SimpleRankAvatar({ 
  src, 
  name = '', 
  tier, 
  size = 'md',
  className 
}: SimpleRankAvatarProps) {
  const config = tierConfig[tier];
  const initials = name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2) || '?';

  // For grand keeper, use a special animated ring
  const isGrandKeeper = tier === 'grandkeeper';

  return (
    <div className={cn('relative', className)}>
      {/* Animated ring for Grand Keeper */}
      {isGrandKeeper && (
        <div className="absolute inset-0 rounded-full bg-medal-gold animate-pulse opacity-50" 
          style={{ 
            margin: size === 'xl' ? '-4px' : size === 'lg' ? '-3px' : '-2px',
          }} 
        />
      )}
      <Avatar className={cn(
        sizeClasses[size],
        ringWidthClasses[size],
        'ring-offset-1 ring-offset-background',
        config.ringClass,
      )}>
        {src && <AvatarImage src={src} alt={name} className="object-cover" />}
        <AvatarFallback className={cn(
          'font-bold',
          config.fillClass,
          textSizeClasses[size],
        )}>
          {initials}
        </AvatarFallback>
      </Avatar>
    </div>
  );
}
