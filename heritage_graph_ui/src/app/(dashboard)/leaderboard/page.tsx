import { permanentRedirect } from 'next/navigation';

/** The leaderboard became the Contributors credits list. */
export default function LeaderboardPage() {
  permanentRedirect('/community/contributors');
}
