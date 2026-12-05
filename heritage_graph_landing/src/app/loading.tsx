import { PageSkeleton } from "@/components/landing/Skeletons";

/** Shown while a record or explore page waits on the catalog. The home page streams its own rails. */
export default function Loading() {
  return <PageSkeleton />;
}
