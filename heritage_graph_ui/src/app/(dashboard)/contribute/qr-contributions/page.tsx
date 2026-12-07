'use client';

import { QrContributionsView } from '@/components/qr/qr-contributions-view';

/**
 * The same notes as /curation/qr-contributions, opened from Contribute so the
 * Contribute sidebar and its way back stay in place. Read-only unless the API
 * says the reader can review.
 */
export default function QRContributionsContributePage() {
  return <QrContributionsView from="contribute" />;
}
