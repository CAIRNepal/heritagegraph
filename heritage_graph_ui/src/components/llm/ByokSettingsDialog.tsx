'use client';

import { useTranslations } from 'next-intl';

import { HgIcon } from '@/components/hg-icon';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

import { ByokSettingsForm } from './ByokSettingsForm';

interface ByokSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Settings for using the visitor's own model provider (bring your own key)
 * in the assistant chat and the AI story retelling.
 */
export function ByokSettingsDialog({ open, onOpenChange }: ByokSettingsDialogProps) {
  const t = useTranslations('byok');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2 font-serif text-2xl font-semibold">
            <HgIcon name="settings" size={20} />
            {t('title')}
          </DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <ByokSettingsForm active={open} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}
