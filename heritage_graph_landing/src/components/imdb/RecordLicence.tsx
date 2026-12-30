"use client";

import { LicenceLink } from "@/components/imdb/LicenceLink";
import type { HeritageRecord } from "@/lib/heritage-record";
import { useT } from "@/lib/use-t";

interface RecordLicenceProps {
  record: HeritageRecord;
}

/** What may be done with the record's data: its own licence, else the backend's licence line. */
export function RecordLicence({ record }: RecordLicenceProps) {
  const t = useT("record.sidebar");
  if (!record.licence) return <>{record.dataLicence}</>;
  return (
    <>
      {t("licenceBefore")} <LicenceLink licence={record.licence} />. {t("licenceAfter")}
    </>
  );
}
