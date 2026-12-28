import { Suspense } from "react";

import { UserDirectory, UserListSkeleton } from "@/components/platform-admin/user-directory";

export default function PlatformAdminUsersPage() {
  return (
    <Suspense fallback={<UserListSkeleton />}>
      <UserDirectory />
    </Suspense>
  );
}
