'use client';

import { Check, ChevronsUpDown, Search, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

const SEARCH_DELAY_MS = 300;

interface ListSearchProps {
  value: string;
  /** Called with the trimmed text once typing pauses. */
  onChange: (value: string) => void;
  /** Placeholder and accessible name. */
  label: string;
  className?: string;
}

/** Search box for a list: waits for a pause in typing and can be cleared. */
export function ListSearch({ value, onChange, label, className }: ListSearchProps) {
  const t = useTranslations('list');
  const [draft, setDraft] = useState(value);
  const sent = useRef(value);
  const notify = useRef(onChange);
  useEffect(() => {
    notify.current = onChange;
  });

  // The value changed from outside (filters cleared, browser back).
  useEffect(() => {
    if (value === sent.current) return;
    sent.current = value;
    setDraft(value);
  }, [value]);

  useEffect(() => {
    const next = draft.trim();
    if (next === sent.current) return;
    const id = window.setTimeout(() => {
      sent.current = next;
      notify.current(next);
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [draft]);

  return (
    <InputGroup className={cn('h-11 w-full bg-background sm:max-w-sm', className)}>
      <InputGroupAddon>
        <Search aria-hidden />
      </InputGroupAddon>
      <InputGroupInput
        type="text"
        role="searchbox"
        enterKeyHint="search"
        autoComplete="off"
        aria-label={label}
        placeholder={label}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      {draft ? (
        <InputGroupAddon align="inline-end">
          <InputGroupButton size="icon-sm" aria-label={t('clearSearch')} onClick={() => setDraft('')}>
            <X aria-hidden />
          </InputGroupButton>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  );
}

export interface FilterOption {
  value: string;
  label: string;
}

interface ListFilterProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly FilterOption[];
  className?: string;
}

/** More options than this get a type-to-find list instead of a plain menu. */
const SEARCHABLE_FROM = 13;

/** One filter of a list. Long option lists become searchable. */
export function ListFilter(props: ListFilterProps) {
  const { label, value, onChange, options, className } = props;
  if (options.length >= SEARCHABLE_FROM) return <SearchableFilter {...props} />;
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className={cn('w-full bg-background data-[size=default]:h-11 sm:w-48', className)}>
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

function SearchableFilter({ label, value, onChange, options, className }: ListFilterProps) {
  const t = useTranslations('list');
  const [open, setOpen] = useState(false);
  const listId = useId();
  const current = options.find((o) => o.value === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={current ? `${label}: ${current.label}` : label}
          className={cn('h-11 w-full justify-between font-normal sm:w-56', className)}
        >
          <span className="truncate">{current?.label ?? label}</span>
          <ChevronsUpDown aria-hidden data-icon="inline-end" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <Command>
          <CommandInput placeholder={label} />
          <CommandList id={listId}>
            <CommandEmpty>{t('noOption')}</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.value}
                  value={`${o.label} ${o.value}`}
                  onSelect={() => {
                    onChange(o.value);
                    setOpen(false);
                  }}
                >
                  <Check aria-hidden className={cn(o.value !== value && 'opacity-0')} />
                  {o.label}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
