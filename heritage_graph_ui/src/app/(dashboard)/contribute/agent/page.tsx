import { redirect } from "next/navigation";

/** The agent bundle upload was replaced by the dataset upload page. */
export default function ContributeAgentRedirectPage() {
  redirect("/contribute/dataset");
}
