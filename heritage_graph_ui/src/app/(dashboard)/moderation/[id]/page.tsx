import { ModerationDetail } from "@/components/moderation/ModerationDetail";
import { ModeratorGate } from "@/components/moderation/ModeratorGate";

export default async function ModerationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <ModeratorGate>
      <ModerationDetail id={id} />
    </ModeratorGate>
  );
}
