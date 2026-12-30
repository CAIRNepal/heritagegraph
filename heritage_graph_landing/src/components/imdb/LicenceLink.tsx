import type { DataLicence } from "@/lib/heritage-record";

interface LicenceLinkProps {
  licence: DataLicence;
}

/** A licence by name, linked to its text when the address is known. */
export function LicenceLink({ licence }: LicenceLinkProps) {
  if (!licence.url) return <>{licence.name}</>;
  return (
    <a href={licence.url} rel="license noopener noreferrer" className="underline underline-offset-2 hover:decoration-2">
      {licence.name}
    </a>
  );
}
