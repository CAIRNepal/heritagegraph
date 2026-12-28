import { ModerationQueue } from "@/components/moderation/ModerationQueue";
import { ModeratorGate } from "@/components/moderation/ModeratorGate";
import { WithdrawalRequests } from "@/components/moderation/WithdrawalRequests";

export default function ModerationPage() {
  return (
    <ModeratorGate>
      <ModerationQueue />
      <WithdrawalRequests />
    </ModeratorGate>
  );
}
