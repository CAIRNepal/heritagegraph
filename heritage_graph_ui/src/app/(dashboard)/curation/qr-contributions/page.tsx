'use client';

import { QrContributionsView } from '@/components/qr/qr-contributions-view';

/** Reviewers' entry (Curate sidebar). Contributors use /contribute/qr-contributions. */
export default function QRContributionsCurationPage() {
  return <QrContributionsView from="curate" />;
}
