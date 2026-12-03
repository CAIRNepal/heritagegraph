import type { SidebarContent } from "@/lib/sidebar-content";

/** Dummy sidebar content until collections, quizzes and features have a backend. */
export const SIDEBAR_DUMMY: SidebarContent = {
  feature: {
    title: "Living heritage of the Kathmandu Valley",
    blurb: "A curated look at the festivals, shrines and guthis that keep the valley's traditions alive.",
    href: "/explore",
  },
  featureBySlug: {
    "pashupatinath-temple": {
      title: "Pashupatinath after dark",
      blurb: "How the Sandhya Aarati turns the Bagmati ghats into a nightly ceremony.",
      href: "/heritage/sandhya-aarati",
    },
    "indra-jatra": {
      title: "The Kumari chariot festival",
      blurb: "Eight days of masked dances and processions in Basantapur.",
      href: "/heritage/kumari-ghar-guthi",
    },
  },
  editorial: [
    {
      id: "valley-shrines",
      title: "Shrines of the Valley",
      curator: "HeritageGraph editors",
      slugs: ["pashupatinath-temple", "swayambhunath-stupa", "changu-narayan"],
    },
    {
      id: "festival-calendar",
      title: "A year of festivals",
      curator: "HeritageGraph editors",
      slugs: ["indra-jatra", "maha-shivaratri", "buddha-purnima"],
    },
    {
      id: "world-heritage",
      title: "UNESCO-listed sites",
      curator: "HeritageGraph editors",
      slugs: ["pashupatinath-temple", "swayambhunath-stupa", "changu-narayan"],
    },
  ],
  community: [
    {
      id: "pilgrim-route",
      title: "A pilgrim's week in Kathmandu",
      curator: "Community member",
      slugs: ["pashupatinath-temple", "swayambhunath-stupa", "maha-shivaratri"],
    },
    {
      id: "festival-photos",
      title: "Festival street photography",
      curator: "Community member",
      slugs: ["indra-jatra", "buddha-purnima"],
    },
  ],
  quizzes: [
    { id: "quiz-monuments", title: "Name that monument", questionCount: 8, categories: ["monuments"] },
    { id: "quiz-festivals", title: "Festivals of Nepal", questionCount: 10, categories: ["festivals"] },
    { id: "quiz-deities", title: "Deities and their symbols", questionCount: 6, categories: ["deities"] },
  ],
};
