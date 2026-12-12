import { HeritageSurvey } from "@/components/survey/HeritageSurvey";

export const metadata = {
  title: "Contribution survey · HeritageGraph",
  description:
    "Share what you know about Nepal's heritage, one question at a time: temples, people, festivals, documents and the links between them.",
};

export default function SurveyPage() {
  return <HeritageSurvey />;
}
