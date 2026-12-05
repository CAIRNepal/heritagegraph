import { ModerationQueue } from "@/components/moderation/ModerationQueue";
import { ModeratorGate } from "@/components/moderation/ModeratorGate";

export default function ModerationPage() {
  return (
    <ModeratorGate>
      <ModerationQueue />
    </ModeratorGate>
  );
}
