'use client';

import { useState } from 'react';
import { IconChevronDown, IconChevronUp } from '@tabler/icons-react';

import { ERAS, eraOf, type AtlasPlace } from '@/lib/heritage-atlas/atlas-model';
import { NODE_TYPE_CONFIG } from '@/app/(site)/heritage-museum/heritage-data';
import { cn } from '@/lib/utils';

import { ERA_COLOR_VARS, useAtlasWords } from './atlas-words';

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex overflow-hidden border border-border bg-card">
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn('cursor-pointer px-3 py-1.5 text-[13px] whitespace-nowrap', value === v ? 'bg-foreground text-background' : 'text-foreground hover:bg-muted')}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

interface MapControlsProps {
  onExtent: (kind: 'nepal' | 'valley') => void;
  basemap: 'terrain' | 'streets';
  onBasemap: (b: 'terrain' | 'streets') => void;
  colorBy: 'kind' | 'period';
  onColorBy: (c: 'kind' | 'period') => void;
  places: AtlasPlace[];
}

/** Extent and base-map switches, and the key, over the top-left of the map. */
export function MapControls({ onExtent, basemap, onBasemap, colorBy, onColorBy, places }: MapControlsProps) {
  const { t, eraName, eraSpan } = useAtlasWords();
  // Closed until asked for: open, it covered the map's north-west on every
  // screen, and the markers' colours are the record kinds the rail already names.
  const [keyOpen, setKeyOpen] = useState(false);
  const rows: [string, string][] =
    colorBy === 'kind'
      ? [...new Map(places.map((p) => [p.node.nodeType, NODE_TYPE_CONFIG[p.node.nodeType]])).values()]
          .filter(Boolean)
          .sort((a, b) => a.label.localeCompare(b.label))
          .map((c) => [c.color, c.label])
      : ERAS.filter((e) => places.some((p) => eraOf(p.year) === e.id)).map((e) => [`var(${ERA_COLOR_VARS[e.id]})`, `${eraName(e.id)} · ${eraSpan(e.id)}`]);
  return (
    <div className="pointer-events-none absolute top-3 left-3 z-[500] grid max-w-[calc(100%-1.5rem)] justify-items-start gap-2">
      <div className="pointer-events-auto flex flex-wrap gap-2">
        <div role="group" aria-label={t('extentLabel')} className="flex overflow-hidden border border-border bg-card">
          <button type="button" onClick={() => onExtent('nepal')} className="cursor-pointer px-3 py-1.5 text-[13px] whitespace-nowrap text-foreground hover:bg-muted">
            {t('extentNepal')}
          </button>
          <button type="button" onClick={() => onExtent('valley')} className="cursor-pointer border-l border-border px-3 py-1.5 text-[13px] whitespace-nowrap text-foreground hover:bg-muted">
            {t('extentValley')}
          </button>
        </div>
        <Segmented label={t('basemapLabel')} value={basemap} options={[['terrain', t('basemapTerrain')], ['streets', t('basemapStreets')]]} onChange={onBasemap} />
      </div>
      <div className="pointer-events-auto grid max-w-[15rem] gap-1 border border-border bg-card px-2.5 py-2 text-[11.5px] text-foreground">
        <button
          type="button"
          aria-expanded={keyOpen}
          aria-controls="atlas-key"
          onClick={() => setKeyOpen((o) => !o)}
          className="label-caps inline-flex cursor-pointer items-center gap-1 text-left text-foreground"
        >
          {t('mapKey')}
          {keyOpen ? <IconChevronUp className="size-3.5" aria-hidden /> : <IconChevronDown className="size-3.5" aria-hidden />}
        </button>
        <div id="atlas-key" hidden={!keyOpen} className="grid gap-1">
        <Segmented label={t('colorBy')} value={colorBy} options={[['kind', t('byKind')], ['period', t('byPeriod')]]} onChange={onColorBy} />
        <ul className="m-0 grid list-none gap-1 p-0 pt-1">
          {rows.map(([c, l]) => (
            <li key={l} className="flex items-center gap-1.5">
              <span className="size-[9px] shrink-0 rounded-full" style={{ background: c }} aria-hidden />
              {l}
            </li>
          ))}
        </ul>
        </div>
      </div>
    </div>
  );
}
