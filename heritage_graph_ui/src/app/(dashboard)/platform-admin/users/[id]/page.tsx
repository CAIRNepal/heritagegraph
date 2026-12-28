"use client";

import { useParams } from "next/navigation";

import { UserAdminProfile } from "@/components/platform-admin/user-admin-profile";

export default function PlatformAdminUserDetailPage() {
  const { id } = useParams<{ id: string }>();
  return <UserAdminProfile key={id} id={id} />;
}
