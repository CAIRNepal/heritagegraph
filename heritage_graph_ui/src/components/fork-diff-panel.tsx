'use client';

import { Equal, Minus, Plus } from 'lucide-react';

import type { CrossEntityDiff } from '@/hooks/use-contributions';
import { isSystemKey } from '@/lib/knowledge/record-proposal';
import { cn } from '@/lib/utils';

interface ForkDiffPanelProps {
  diff: CrossEntityDiff;
}

/** Field by field comparison of a contribution and its fork. */
export function ForkDiffPanel({ diff }: ForkDiffPanelProps) {
  const entries = Object.entries(diff.diff).filter(([key]) => !isSystemKey(key));
  const addedCount = entries.filter(([, v]) => v.old === null || v.old === '' || v.old === undefined).length;
  const removedCount = entries.filter(([, v]) => v.new === null || v.new === '' || v.new === undefined).length;
  const changedCount = entries.length - addedCount - removedCount;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-medium text-sm">
            Comparing: <span className="text-muted-foreground">{diff.entity_name}</span>
            {' vs '}
            <span className="text-muted-foreground">{diff.fork_entity_name}</span>
          </h3>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="flex items-center gap-1 text-success"><Plus className="h-3 w-3" /> {addedCount} added</span>
          <span className="flex items-center gap-1 text-destructive"><Minus className="h-3 w-3" /> {removedCount} removed</span>
          <span className="flex items-center gap-1 text-warning"><Equal className="h-3 w-3" /> {changedCount} changed</span>
        </div>
      </div>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-4">No differences found.</p>
      ) : (
        <div className="overflow-x-auto border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="text-left px-3 py-2 font-medium w-1/4">Field</th>
                <th className="text-left px-3 py-2 font-medium w-[37.5%]">Original</th>
                <th className="text-left px-3 py-2 font-medium w-[37.5%]">Fork</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(([field, { old: oldVal, new: newVal }]) => {
                const isAdded = oldVal === null || oldVal === '' || oldVal === undefined;
                const isRemoved = newVal === null || newVal === '' || newVal === undefined;
                return (
                  <tr key={field} className="border-b last:border-b-0">
                    <td className="px-3 py-2 font-mono text-xs align-top">{field.replace(/_/g, ' ')}</td>
                    <td className={cn('px-3 py-2 text-xs align-top break-words', isAdded && 'text-muted-foreground', !isAdded && !isRemoved && 'bg-destructive/10')}>
                      {isAdded ? <span className="italic">—</span> : typeof oldVal === 'object' ? <pre className="whitespace-pre-wrap font-mono">{JSON.stringify(oldVal, null, 2)}</pre> : String(oldVal)}
                    </td>
                    <td className={cn('px-3 py-2 text-xs align-top break-words', isRemoved && 'text-muted-foreground', (isAdded || (!isAdded && !isRemoved)) && 'bg-success/10')}>
                      {isRemoved ? <span className="italic">—</span> : typeof newVal === 'object' ? <pre className="whitespace-pre-wrap font-mono">{JSON.stringify(newVal, null, 2)}</pre> : String(newVal)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
