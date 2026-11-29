import MyContributionsClient from "./page-client";

export const metadata = {
  title: "My contributions",
  description: "Track the status and reviewer feedback of everything you've contributed.",
};

export default function MyContributionsPage() {
  return <MyContributionsClient />;
}
