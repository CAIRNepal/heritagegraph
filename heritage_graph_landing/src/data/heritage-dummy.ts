/**
 * Dummy records for the IMDb-style landing and title pages. Test data only:
 * swap `getEntity`/`listEntities` for the live API when the layout is signed off.
 */

export type DummyCategory = "monuments" | "festivals" | "deities" | "persons" | "guthis" | "rituals";

export const CATEGORY_LABEL: Record<DummyCategory, string> = {
  monuments: "Monument",
  festivals: "Festival",
  deities: "Deity",
  persons: "Person",
  guthis: "Guthi",
  rituals: "Ritual",
};

export interface Credit {
  slug?: string; // links to another dummy entity when present
  name: string;
  role: string;
  category: DummyCategory;
}

export interface Review {
  title: string;
  author: string;
  body: string;
  score: number;
  date: string;
}

export interface TimelineItem {
  label: string;
  title: string;
  summary: string;
  date: string;
}

export interface HeritageEntity {
  slug: string;
  category: DummyCategory;
  name: string;
  nameNe: string;
  tagline: string;
  period: string;
  location: string;
  tags: string[];
  /** Community confidence on a 0-10 scale, like a title rating. */
  rating: number;
  ratingCount: number;
  rank: number;
  summary: string;
  storyline: string[];
  gallery: { caption: string; credit: string }[];
  credits: Credit[];
  timeline: TimelineItem[];
  trivia: { label: string; text: string }[];
  reviews: Review[];
  details: { label: string; value: string }[];
  related: string[];
  sources: string[];
}

export const ENTITIES: HeritageEntity[] = [
  {
    slug: "pashupatinath-temple",
    category: "monuments",
    name: "Pashupatinath Temple",
    nameNe: "पशुपतिनाथ मन्दिर",
    tagline: "The sacred Shaiva complex on the banks of the Bagmati.",
    period: "5th c. CE (current form 1697)",
    location: "Kathmandu, Bagmati Province",
    tags: ["UNESCO World Heritage", "Shaivism", "Pagoda", "Pilgrimage"],
    rating: 9.4,
    ratingCount: 12840,
    rank: 1,
    summary:
      "A vast temple precinct on the Bagmati river, the most important Shaiva pilgrimage site in Nepal and a centre of cremation, ritual and festival life.",
    storyline: [
      "The temple complex grew over many centuries around the central shrine of Pashupati, an aspect of Shiva. Its present gilded-roof pagoda dates to the late seventeenth century, though inscriptions point to a far older foundation.",
      "Around the main shrine stand hundreds of smaller temples, ghats, hermitages and inscriptions. Daily worship, the evening aarati and the great Maha Shivaratri gathering keep the site continuously alive.",
    ],
    gallery: [
      { caption: "Main shrine from the western gate", credit: "HeritageGraph archive" },
      { caption: "Evening aarati on the Bagmati ghats", credit: "HeritageGraph archive" },
      { caption: "Gilded roof detail", credit: "HeritageGraph archive" },
      { caption: "Shivaratri pilgrims", credit: "HeritageGraph archive" },
      { caption: "Arya Ghat at dawn", credit: "HeritageGraph archive" },
      { caption: "Stone inscription near the east stairs", credit: "HeritageGraph archive" },
    ],
    credits: [
      { slug: "pashupati-shiva", name: "Pashupati", role: "Presiding deity", category: "deities" },
      { slug: "maha-shivaratri", name: "Maha Shivaratri", role: "Principal festival", category: "festivals" },
      { slug: "pashupati-area-guthi", name: "Pashupati Area Development Trust", role: "Custodian", category: "guthis" },
      { name: "Bhandarkhal Priests", role: "Ritual officiants", category: "persons" },
      { name: "Pratap Malla", role: "Patron, 17th c.", category: "persons" },
      { name: "Sandhya Aarati", role: "Daily ritual", category: "rituals" },
    ],
    timeline: [
      { label: "Origin", title: "Early foundation", summary: "Lichchhavi-era inscriptions mention the shrine.", date: "c. 5th c. CE" },
      { label: "Rebuilt", title: "Malla patronage", summary: "Major reconstruction after termite damage.", date: "1697" },
      { label: "Listed", title: "UNESCO inscription", summary: "Kathmandu Valley World Heritage property.", date: "1979" },
    ],
    trivia: [
      { label: "Access", text: "Only Hindus may enter the inner sanctum; the east bank terraces are open to all visitors." },
      { label: "Name", text: "Pashupati means Lord of the Animals, an epithet of Shiva." },
    ],
    reviews: [
      { title: "A living site, not a museum", author: "curator_ram", body: "The rituals here run unbroken from dawn. Documenting the ghats means documenting the people who use them every day.", score: 10, date: "12 Mar 2026" },
      { title: "Needs better inscription records", author: "newar_scribe", body: "Several stone inscriptions on the east stairs are still undigitised. Worth a contribution drive.", score: 8, date: "2 Feb 2026" },
    ],
    details: [
      { label: "Official name", value: "Pashupatinath Temple" },
      { label: "Alternate names", value: "Pashupati Area, Deopatan" },
      { label: "Architectural style", value: "Nepalese pagoda" },
      { label: "Materials", value: "Brick, timber, gilded copper" },
      { label: "Existence status", value: "Extant" },
      { label: "Coordinates", value: "27.7109 N, 85.3485 E" },
    ],
    related: ["changu-narayan", "maha-shivaratri", "pashupati-shiva", "swayambhunath-stupa"],
    sources: ["UNESCO World Heritage Centre", "Department of Archaeology, Nepal"],
  },
  {
    slug: "swayambhunath-stupa",
    category: "monuments",
    name: "Swayambhunath Stupa",
    nameNe: "स्वयम्भूनाथ स्तुप",
    tagline: "The hilltop stupa watching over the Kathmandu Valley.",
    period: "c. 5th c. CE",
    location: "Kathmandu, Bagmati Province",
    tags: ["UNESCO World Heritage", "Buddhism", "Stupa"],
    rating: 9.1,
    ratingCount: 9320,
    rank: 2,
    summary: "A hilltop Buddhist stupa with painted eyes, shared by Buddhist and Hindu devotees and known for its resident monkeys.",
    storyline: [
      "Legend holds that the valley was once a lake and that a lotus bearing a self-arisen flame grew where the stupa now stands.",
      "The whitewashed dome carries the all-seeing eyes of Buddha and is ringed by prayer wheels, shrines and monasteries.",
    ],
    gallery: [
      { caption: "The stupa from the eastern stairs", credit: "HeritageGraph archive" },
      { caption: "Prayer wheels at the base", credit: "HeritageGraph archive" },
      { caption: "Buddha eyes on the harmika", credit: "HeritageGraph archive" },
    ],
    credits: [
      { slug: "buddha-purnima", name: "Buddha Purnima", role: "Principal festival", category: "festivals" },
      { name: "Manjushri", role: "Founding legend", category: "deities" },
      { name: "Shantikar Acharya", role: "Traditional founder", category: "persons" },
    ],
    timeline: [
      { label: "Origin", title: "Earliest structure", summary: "Inscription dated to the Lichchhavi period.", date: "c. 460 CE" },
      { label: "Restored", title: "Post-earthquake works", summary: "Repairs after the 2015 earthquake.", date: "2016-2023" },
    ],
    trivia: [{ label: "Nickname", text: "Often called the Monkey Temple for its resident macaques." }],
    reviews: [{ title: "Best at sunrise", author: "valley_walker", body: "Go before the crowds. The hill setting is the whole point.", score: 9, date: "20 Jan 2026" }],
    details: [
      { label: "Official name", value: "Swayambhunath" },
      { label: "Architectural style", value: "Stupa" },
      { label: "Existence status", value: "Extant" },
      { label: "Coordinates", value: "27.7149 N, 85.2904 E" },
    ],
    related: ["pashupatinath-temple", "buddha-purnima", "changu-narayan"],
    sources: ["UNESCO World Heritage Centre"],
  },
  {
    slug: "changu-narayan",
    category: "monuments",
    name: "Changu Narayan Temple",
    nameNe: "चाँगुनारायण मन्दिर",
    tagline: "Nepal's oldest known temple, rich in Lichchhavi stonework.",
    period: "5th c. CE",
    location: "Bhaktapur, Bagmati Province",
    tags: ["UNESCO World Heritage", "Vaishnavism", "Lichchhavi"],
    rating: 8.9,
    ratingCount: 5410,
    rank: 5,
    summary: "A two-tiered Vaishnava temple on a ridge east of Bhaktapur, holding the oldest dated inscription in Nepal.",
    storyline: ["The temple courtyard preserves Lichchhavi sculpture, including a Garuda pillar bearing the 464 CE inscription of King Manadeva."],
    gallery: [
      { caption: "Garuda pillar", credit: "HeritageGraph archive" },
      { caption: "Struts with carved deities", credit: "HeritageGraph archive" },
    ],
    credits: [
      { name: "Vishnu Vikranta", role: "Principal image", category: "deities" },
      { name: "Manadeva", role: "Inscription patron", category: "persons" },
    ],
    timeline: [{ label: "Inscribed", title: "Manadeva pillar", summary: "Oldest dated inscription in Nepal.", date: "464 CE" }],
    trivia: [{ label: "Note", text: "The temple appears on the Nepali two-rupee note." }],
    reviews: [{ title: "Quiet and rewarding", author: "stone_reader", body: "Far fewer visitors than Durbar Square and the carvings are better.", score: 9, date: "5 Dec 2025" }],
    details: [
      { label: "Official name", value: "Changu Narayan" },
      { label: "Architectural style", value: "Nepalese pagoda" },
      { label: "Existence status", value: "Extant" },
    ],
    related: ["pashupatinath-temple", "swayambhunath-stupa"],
    sources: ["Department of Archaeology, Nepal"],
  },
  {
    slug: "indra-jatra",
    category: "festivals",
    name: "Indra Jatra",
    nameNe: "इन्द्रजात्रा",
    tagline: "Eight days of chariots, masked dances and the living goddess.",
    period: "Annual, Bhadra-Ashwin (Sept)",
    location: "Kathmandu Durbar Square",
    tags: ["Newar", "Chariot festival", "Masked dance", "Kumari"],
    rating: 9.2,
    ratingCount: 7780,
    rank: 3,
    summary: "Kathmandu's great street festival honouring Indra and Bhairav, with the Kumari chariot procession at its centre.",
    storyline: [
      "A lingo pole is raised in front of the old palace and the masked Lakhey and Pulukisi dances move through the old city.",
      "On the last days the Kumari, Ganesh and Bhairav chariots are pulled through the streets by crowds of residents.",
    ],
    gallery: [
      { caption: "Raising the lingo", credit: "HeritageGraph archive" },
      { caption: "Lakhey dance", credit: "HeritageGraph archive" },
      { caption: "Kumari chariot at Basantapur", credit: "HeritageGraph archive" },
    ],
    credits: [
      { slug: "kumari-ghar-guthi", name: "Kumari Ghar Guthi", role: "Organiser", category: "guthis" },
      { name: "Living Kumari", role: "Central figure", category: "deities" },
      { name: "Lakhey Dance", role: "Ritual", category: "rituals" },
    ],
    timeline: [
      { label: "Day 1", title: "Raising the lingo", summary: "The Yosin pole is erected.", date: "Day 1" },
      { label: "Day 3", title: "Kumari Jatra", summary: "First chariot procession.", date: "Day 3" },
      { label: "Day 8", title: "Lowering the lingo", summary: "The pole is lowered and the festival ends.", date: "Day 8" },
    ],
    trivia: [{ label: "Tradition", text: "The Kumari blesses the head of state with a tika during the festival." }],
    reviews: [{ title: "Unmissable", author: "kathmandu_local", body: "The street atmosphere is unlike any other festival in the valley.", score: 10, date: "14 Sep 2025" }],
    details: [
      { label: "Festival type", value: "Street procession" },
      { label: "Duration", value: "8 days" },
      { label: "Location", value: "Kathmandu Durbar Square" },
    ],
    related: ["kumari-ghar-guthi", "pashupatinath-temple", "maha-shivaratri"],
    sources: ["Kathmandu Metropolitan City records"],
  },
  {
    slug: "maha-shivaratri",
    category: "festivals",
    name: "Maha Shivaratri",
    nameNe: "महाशिवरात्रि",
    tagline: "The great night of Shiva at Pashupatinath.",
    period: "Annual, Falgun (Feb-Mar)",
    location: "Pashupatinath, Kathmandu",
    tags: ["Shaivism", "Pilgrimage", "Night vigil"],
    rating: 9.0,
    ratingCount: 6120,
    rank: 4,
    summary: "A night-long vigil drawing hundreds of thousands of pilgrims and sadhus to the Pashupatinath precinct.",
    storyline: ["Devotees fast, keep the night vigil and bathe in the Bagmati while sadhus arrive from across South Asia."],
    gallery: [
      { caption: "Sadhus gathering at the ghats", credit: "HeritageGraph archive" },
      { caption: "Night vigil fires", credit: "HeritageGraph archive" },
    ],
    credits: [
      { slug: "pashupati-shiva", name: "Pashupati", role: "Honoured deity", category: "deities" },
      { slug: "pashupatinath-temple", name: "Pashupatinath Temple", role: "Venue", category: "monuments" },
    ],
    timeline: [{ label: "Night", title: "Main vigil", summary: "Worship continues until dawn.", date: "Chaturdashi night" }],
    trivia: [{ label: "Crowds", text: "Attendance is commonly reported in the hundreds of thousands." }],
    reviews: [{ title: "Intense and humbling", author: "pilgrim_notes", body: "Plan a day ahead; the ghats are packed by midday.", score: 9, date: "27 Feb 2026" }],
    details: [
      { label: "Festival type", value: "Religious" },
      { label: "Duration", value: "1 night" },
    ],
    related: ["pashupatinath-temple", "pashupati-shiva"],
    sources: ["Pashupati Area Development Trust"],
  },
  {
    slug: "buddha-purnima",
    category: "festivals",
    name: "Buddha Purnima",
    nameNe: "बुद्ध पूर्णिमा",
    tagline: "The birth, enlightenment and passing of the Buddha.",
    period: "Annual, Baisakh (May)",
    location: "Lumbini and Swayambhunath",
    tags: ["Buddhism", "Full moon"],
    rating: 8.8,
    ratingCount: 4020,
    rank: 6,
    summary: "A full-moon observance marked with butter lamps, processions and offerings at stupas across Nepal.",
    storyline: ["Monasteries hold readings and processions; Lumbini, the Buddha's birthplace, hosts the largest gatherings."],
    gallery: [{ caption: "Butter lamps at the stupa", credit: "HeritageGraph archive" }],
    credits: [{ slug: "swayambhunath-stupa", name: "Swayambhunath Stupa", role: "Venue", category: "monuments" }],
    timeline: [{ label: "Full moon", title: "Procession", summary: "Circumambulation of the stupa.", date: "Baisakh Purnima" }],
    trivia: [{ label: "Name", text: "Also called Vesak or Swanya Punhi in Newar communities." }],
    reviews: [{ title: "Calm and beautiful", author: "monastery_friend", body: "Evening lamp-lighting is the highlight.", score: 9, date: "23 May 2025" }],
    details: [{ label: "Festival type", value: "Religious" }],
    related: ["swayambhunath-stupa"],
    sources: ["Lumbini Development Trust"],
  },
  {
    slug: "pashupati-shiva",
    category: "deities",
    name: "Pashupati",
    nameNe: "पशुपति",
    tagline: "Shiva as Lord of all living beings.",
    period: "Ancient",
    location: "Pashupatinath Temple",
    tags: ["Shaivism", "Chaturmukhi linga"],
    rating: 9.3,
    ratingCount: 8100,
    rank: 7,
    summary: "The presiding form of Shiva at Pashupatinath, worshipped as a four-faced linga.",
    storyline: ["The image is a black stone linga with four faces facing the cardinal directions, with a fifth, unseen, facing upward."],
    gallery: [{ caption: "Chaturmukhi linga (reproduction)", credit: "HeritageGraph archive" }],
    credits: [{ slug: "pashupatinath-temple", name: "Pashupatinath Temple", role: "Principal shrine", category: "monuments" }],
    timeline: [],
    trivia: [{ label: "Form", text: "Five faces are described in tradition; four are visible." }],
    reviews: [],
    details: [
      { label: "Religious tradition", value: "Shaivism" },
      { label: "Alternate names", value: "Pashupatinath, Lord of Animals" },
    ],
    related: ["pashupatinath-temple", "maha-shivaratri"],
    sources: ["Department of Archaeology, Nepal"],
  },
  {
    slug: "kumari-ghar-guthi",
    category: "guthis",
    name: "Kumari Ghar Guthi",
    nameNe: "कुमारी घर गुठी",
    tagline: "The trust that keeps the Kumari tradition.",
    period: "Medieval",
    location: "Kathmandu Durbar Square",
    tags: ["Newar", "Trust"],
    rating: 8.6,
    ratingCount: 1900,
    rank: 8,
    summary: "A traditional Newar guthi responsible for the Kumari's household and her ritual calendar.",
    storyline: ["The guthi organises the Kumari's public appearances, chariot festivals and household upkeep."],
    gallery: [{ caption: "Kumari Ghar courtyard", credit: "HeritageGraph archive" }],
    credits: [{ slug: "indra-jatra", name: "Indra Jatra", role: "Festival organised", category: "festivals" }],
    timeline: [],
    trivia: [],
    reviews: [],
    details: [{ label: "Guthi type", value: "Ritual trust" }, { label: "Location", value: "Basantapur" }],
    related: ["indra-jatra"],
    sources: ["Kathmandu Metropolitan City records"],
  },
];

export function listEntities(): HeritageEntity[] {
  return ENTITIES;
}

export function getEntity(slug: string): HeritageEntity | undefined {
  return ENTITIES.find((e) => e.slug === slug);
}

export function topRated(limit = 6): HeritageEntity[] {
  return [...ENTITIES].sort((a, b) => b.rating - a.rating).slice(0, limit);
}

export function byCategory(category: DummyCategory): HeritageEntity[] {
  return ENTITIES.filter((e) => e.category === category);
}

export function relatedOf(entity: HeritageEntity): HeritageEntity[] {
  return entity.related.flatMap((slug) => {
    const e = getEntity(slug);
    return e ? [e] : [];
  });
}
