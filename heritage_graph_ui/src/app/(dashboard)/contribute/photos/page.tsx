import AddPhotosClient from "./page-client";

export const metadata = {
  title: "Add photographs · HeritageGraph",
  description: "Propose photographs of a published record. They appear after review, as a new version.",
};

export default function AddPhotosPage() {
  return <AddPhotosClient />;
}
