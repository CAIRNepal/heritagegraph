import Link from "next/link";

interface ComingSoonPageProps {
  searchParams: Promise<{ page?: string | string[] }>;
}

export default async function ComingSoonPage({ searchParams }: ComingSoonPageProps) {
  const { page } = await searchParams;
  const name = (Array.isArray(page) ? page[0] : page)?.slice(0, 80) || "This page";
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 px-5 py-24 text-center">
      <h1 className="font-serif text-3xl">{name} is coming soon</h1>
      <p className="text-muted-foreground">
        We are still building this part of HeritageGraph. In the meantime, keep exploring the
        records.
      </p>
      <div className="flex gap-3">
        <Link href="/" className="rounded-md border px-4 py-2 text-sm">
          Home
        </Link>
        <Link
          href="/explore"
          className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
        >
          Explore records
        </Link>
      </div>
    </div>
  );
}
