import { APP_URL } from "./config";

/**
 * Content for /how-it-works. Every claim here mirrors behaviour in the backend
 * (documentation/contribution/PLATFORM_WORKFLOWS.md lists where). Do not add a
 * promise the platform does not keep: no point thresholds, no automatic promotion.
 *
 * Links point at pages of the main app (heritage_graph_ui) or of this site.
 */

const app = (path: string): string => `${APP_URL}${path}`;

export type JourneyIcon =
  | "signin"
  | "write"
  | "waiting"
  | "review"
  | "accepted"
  | "published"
  | "queue"
  | "read"
  | "decide"
  | "conflict"
  | "update";

export interface JourneyBranch {
  label: string;
  text: string;
}

export interface JourneyStage {
  id: string;
  title: string;
  /** Who acts at this stage. */
  actor: string;
  summary: string;
  /** Short, concrete things that happen here. */
  steps: string[];
  /** Who can see the record at this point. */
  visibility: string;
  icon: JourneyIcon;
  branches?: JourneyBranch[];
  link?: { href: string; label: string };
}

export const CONTRIBUTOR_JOURNEY: JourneyStage[] = [
  {
    id: "sign-in",
    title: "Sign in",
    actor: "You",
    summary: "Sign in with Google and accept the contributor terms. Reading the archive never needs an account.",
    steps: ["Choose Sign in, then continue with Google.", "Read and accept the contributor terms.", "You are now a contributor."],
    visibility: "Nothing is created yet.",
    icon: "signin",
    link: { href: app("/auth/login"), label: "Sign in" },
  },
  {
    id: "write",
    title: "Write it up",
    actor: "You",
    summary: "Pick what you are adding. The form follows the heritage ontology, so each field has a clear meaning.",
    steps: [
      "Choose a type: monument, festival, deity, person, guthi, ritual and more.",
      "Fill what you know. Leave out what you do not.",
      "Name your source. A record with no source cannot be accepted.",
    ],
    visibility: "Only you can see your draft.",
    icon: "write",
    link: { href: app("/contribute"), label: "Open the contribute hub" },
  },
  {
    id: "pending",
    title: "Waiting for review",
    actor: "The platform",
    summary: "On submit the record is saved as pending review and every active reviewer is notified.",
    steps: [
      "Your record is saved, with a first revision and an audit entry.",
      "Reviewers get a notification.",
      "You can follow its status any time.",
    ],
    visibility: "You and reviewers. Not public.",
    icon: "waiting",
    link: { href: app("/contribute/my-contributions"), label: "Track my contributions" },
  },
  {
    id: "review",
    title: "A reviewer checks it",
    actor: "A reviewer",
    summary: "A reviewer reads your record next to its source and records a decision.",
    steps: [
      "They compare what you wrote with the source you named.",
      "They check for flags, conflicts and duplicates.",
      "They accept, ask for changes, reject with a reason, or pass it to an expert.",
    ],
    visibility: "You and reviewers. Not public.",
    icon: "review",
    branches: [
      { label: "Changes requested", text: "It comes back to you with notes. Edit and resubmit." },
      { label: "Rejected", text: "You see the reason. It never becomes public." },
      { label: "Escalated", text: "An expert curator decides." },
    ],
    link: { href: app("/curation/review"), label: "See the review queue" },
  },
  {
    id: "accepted",
    title: "Accepted",
    actor: "A reviewer",
    summary: "Acceptance is one atomic step: the reviewed content is applied to the record and its links become accepted claims.",
    steps: [
      "The record's status becomes accepted.",
      "Links you proposed become accepted claims that cite your source.",
      "The change is logged with who accepted it and when.",
    ],
    visibility: "Ready to publish.",
    icon: "accepted",
  },
  {
    id: "published",
    title: "Public",
    actor: "The platform",
    summary: "The accepted record is projected into the public knowledge graph. It appears in browse, search, the open API and this site.",
    steps: [
      "It shows on the record pages and in search.",
      "It joins the public knowledge graph and its relations.",
      "Later edits are staged: the published version stays live until a reviewer accepts the change.",
    ],
    visibility: "Everyone.",
    icon: "published",
    link: { href: "/explore", label: "Browse published records" },
  },
];

export const REVIEWER_JOURNEY: JourneyStage[] = [
  {
    id: "queue",
    title: "Pick from the queue",
    actor: "Reviewer",
    summary: "The queue is sorted into four lanes so the items that need care first are easy to find.",
    steps: [
      "New claims: nobody has reviewed them yet.",
      "Conflicts: two claims disagree.",
      "Flagged: the community raised a concern.",
      "Expiring: a review has waited more than 14 days.",
    ],
    visibility: "Reviewers and staff.",
    icon: "queue",
    link: { href: app("/curation/review"), label: "Open the queue" },
  },
  {
    id: "read",
    title: "Read in three panels",
    actor: "Reviewer",
    summary: "One workspace holds everything needed to judge a contribution, so nobody has to hunt across pages.",
    steps: [
      "Context: the record, its flags, history and earlier reviews.",
      "Submission: the proposed revision, its data and who sent it.",
      "Decision: your verdict, feedback and any conflict resolution.",
    ],
    visibility: "Reviewers and staff.",
    icon: "read",
  },
  {
    id: "decide",
    title: "Decide",
    actor: "Reviewer",
    summary: "Five outcomes cover the real cases. Every decision is kept in the record's history.",
    steps: [
      "Accept: it is correct and sourced.",
      "Accept with edits: right idea, small fixes made by you.",
      "Request changes: the contributor revises.",
      "Reject: a reason is required and shown to the contributor.",
      "Escalate: hand it to an expert curator.",
    ],
    visibility: "Reviewers and staff. The contributor sees the outcome.",
    icon: "decide",
  },
  {
    id: "conflict",
    title: "Settle conflicts",
    actor: "Domain expert or curator",
    summary: "When two claims about the same thing disagree, an expert picks how they relate rather than deleting one.",
    steps: [
      "Supersedes: the new claim replaces the old one.",
      "Coexist: both are true, for example in different traditions.",
      "Existing stands: the new claim is dismissed.",
      "Refines: the new claim adds nuance.",
      "Disputed: left open for further review.",
    ],
    visibility: "Reviewers and staff.",
    icon: "conflict",
    link: { href: app("/curation/conflicts"), label: "Open conflicts" },
  },
  {
    id: "update",
    title: "The graph updates",
    actor: "The platform",
    summary: "On accept, the public graph is updated in the same step. A rejected or withdrawn record is removed from it.",
    steps: [
      "Accepted content goes live in browse, the API and the graph.",
      "A rejected edit leaves the published version untouched.",
      "A curator withdrawal unpublishes the record.",
    ],
    visibility: "Everyone, once accepted.",
    icon: "update",
  },
];

export type ModeIcon = "form" | "improve" | "link" | "duplicate" | "dataset" | "qr" | "project";

export interface ContributionMode {
  id: string;
  name: string;
  icon: ModeIcon;
  /** What it is for, one sentence. */
  purpose: string;
  /** Who it suits. */
  suits: string;
  signIn: boolean;
  /** What you get after sending it. */
  outcome: string;
  /** Absent when the way in is a physical code, not a page. */
  link?: { href: string; label: string };
}

export const CONTRIBUTION_MODES: ContributionMode[] = [
  {
    id: "new-record",
    name: "Add a new record",
    icon: "form",
    purpose: "Describe a monument, festival, deity, person, guthi, ritual or another kind of heritage subject from scratch.",
    suits: "Anyone with a source in hand.",
    signIn: true,
    outcome: "A pending record that a reviewer checks before it goes public.",
    link: { href: app("/contribute"), label: "Start a record" },
  },
  {
    id: "improve",
    name: "Improve an existing record",
    icon: "improve",
    purpose: "Fix or extend something already published: a date, a name, a missing description.",
    suits: "Anyone who spots a gap or an error.",
    signIn: true,
    outcome: "A staged revision. The published version stays live until a reviewer accepts yours.",
    link: { href: app("/contribute/improve"), label: "Find a record to improve" },
  },
  {
    id: "connect",
    name: "Connect two records",
    icon: "link",
    purpose: "Say how two records relate, such as a temple dedicated to a deity, with the source and how sure you are.",
    suits: "Researchers and anyone who knows the links.",
    signIn: true,
    outcome: "A relationship claim. Once accepted it shows on both records.",
    link: { href: app("/contribute/relationship-proposal"), label: "Propose a link" },
  },
  {
    id: "duplicate",
    name: "Flag a duplicate",
    icon: "duplicate",
    purpose: "Tell us that two records describe the same subject so they can be reconciled.",
    suits: "Anyone browsing who notices a repeat.",
    signIn: true,
    outcome: "A proposal for reviewers. Records are never merged silently.",
    link: { href: app("/contribute/entity-proposal"), label: "Propose a match" },
  },
  {
    id: "dataset",
    name: "Upload a dataset",
    icon: "dataset",
    purpose: "Send many records at once as one Turtle (.ttl) file, with its licence and the institution to credit.",
    suits: "Museums, archives, universities and research projects.",
    signIn: true,
    outcome: "An automatic validation report, then a moderator's decision. Approved records credit your institution and licence.",
    link: { href: app("/contribute/dataset"), label: "Upload a file" },
  },
  {
    id: "qr",
    name: "Scan a QR code on site",
    icon: "qr",
    purpose: "Standing at a monument, scan the code printed there and leave a short note about what you see or know.",
    suits: "Visitors and local residents. No account needed.",
    signIn: false,
    outcome: "A note in the reviewers' queue. A reviewer can promote it into a proper record draft.",
  },
  {
    id: "project",
    name: "Work as a project",
    icon: "project",
    purpose: "Organise a group effort, such as a class or a community survey, and send its contributions together.",
    suits: "Teams, schools and community groups.",
    signIn: true,
    outcome: "Project submissions get their own review queue.",
    link: { href: app("/contribute/projects"), label: "Start a project" },
  },
];

export type RoleIcon = "visitor" | "contributor" | "reviewer" | "expert" | "curator" | "moderator" | "admin";

export interface Role {
  id: string;
  name: string;
  icon: RoleIcon;
  summary: string;
  can: string[];
  how: string;
  /** True when a person cannot ask for the role. */
  appointed: boolean;
}

export const ROLES: Role[] = [
  {
    id: "visitor",
    name: "Visitor",
    icon: "visitor",
    summary: "Reads the archive and uses the open data.",
    can: ["Browse, search and save records", "Use the public API", "Leave a site note by QR code"],
    how: "Nothing to do. No account needed.",
    appointed: false,
  },
  {
    id: "contributor",
    name: "Contributor",
    icon: "contributor",
    summary: "Adds and improves records.",
    can: ["Submit, edit and track your own contributions", "Propose links and duplicates", "Upload datasets and run projects"],
    how: "Sign in with Google and accept the terms. Every signed-in person is a contributor.",
    appointed: false,
  },
  {
    id: "community-reviewer",
    name: "Community reviewer",
    icon: "reviewer",
    summary: "Checks new contributions against their sources.",
    can: ["Work the review queue", "Accept, request changes, reject or escalate", "Flag concerns"],
    how: "Send a reviewer request with a short note on your background. Staff or an expert curator decides.",
    appointed: false,
  },
  {
    id: "domain-expert",
    name: "Domain expert",
    icon: "expert",
    summary: "A reviewer with subject expertise, trusted with harder calls.",
    can: ["Everything a community reviewer does", "Override confidence", "Resolve conflicts between claims", "Moderate datasets"],
    how: "Appointed by an expert curator, with your areas of expertise recorded.",
    appointed: true,
  },
  {
    id: "expert-curator",
    name: "Expert curator",
    icon: "curator",
    summary: "Stewards the review community.",
    can: ["Everything a domain expert does", "Assign and change reviewer roles", "Decide escalated items", "Withdraw a published record"],
    how: "Appointed by an admin or another expert curator.",
    appointed: true,
  },
  {
    id: "moderator",
    name: "Moderator",
    icon: "moderator",
    summary: "Guards bulk imports and the shape of the ontology.",
    can: ["Approve or reject dataset uploads", "Retry a failed import", "Manage ontology extension proposals"],
    how: "Given automatically with the domain expert or expert curator role, or granted by an admin.",
    appointed: true,
  },
  {
    id: "admin",
    name: "Admin",
    icon: "admin",
    summary: "Runs the platform and its people.",
    can: ["Everything above", "Manage users and roles", "Operate the deployment"],
    how: "Appointed by CAIR-Nepal. There is no application.",
    appointed: true,
  },
];

export interface RoleStep {
  title: string;
  text: string;
}

export interface RolePath {
  id: string;
  title: string;
  intro: string;
  steps: RoleStep[];
  link?: { href: string; label: string };
}

export const ROLE_PATHS: RolePath[] = [
  {
    id: "reviewer",
    title: "Become a reviewer",
    intro: "Reviewing is open to anyone who can read a source carefully. You apply, and a person decides.",
    steps: [
      { title: "Sign in", text: "You need a contributor account first." },
      { title: "Send a request", text: "Open the reviewer request page and say a little about your background and interests. You can withdraw it later." },
      { title: "Staff decide", text: "Staff or an expert curator reads your note and approves or declines it. The request page shows where it stands." },
      { title: "Start as a community reviewer", text: "Your role carries the areas you know. The review queue and tools open to you." },
    ],
    link: { href: app("/community/reviewer-request"), label: "Request reviewer access" },
  },
  {
    id: "moderator",
    title: "Become a moderator",
    intro: "Moderators protect bulk imports, so the role is granted rather than requested.",
    steps: [
      { title: "Review well", text: "Build a record as a reviewer in the areas you know." },
      { title: "Get recommended", text: "An expert curator can raise you to domain expert, which includes moderation." },
      { title: "Role assigned", text: "The curator sets your role and areas of expertise on the Users page of the platform admin." },
    ],
    link: { href: app("/platform-admin"), label: "Platform admin (curators and admins)" },
  },
  {
    id: "admin",
    title: "Become an admin",
    intro: "Admins hold the keys to users, data and deployment, so the post is appointed by CAIR-Nepal.",
    steps: [
      { title: "Appointed by CAIR-Nepal", text: "There is no public form and no way to request admin access." },
      { title: "Granted by an existing admin", text: "An admin gives the person staff access, which is what makes someone an admin." },
      { title: "Set up for the work", text: "The new admin is given the curator role and groups they need to run reviews and users." },
    ],
  },
];

export interface TrustRule {
  title: string;
  text: string;
}

export const TRUST_RULES: TrustRule[] = [
  { title: "Nothing is public until a reviewer accepts it", text: "Pending, rejected and withdrawn records stay out of browse, the API and the graph." },
  { title: "Every record needs a source", text: "A record that names no source cannot be accepted." },
  { title: "Edits never overwrite in place", text: "A change to a published record is staged. The version you can read stays live until the change is accepted." },
  { title: "Sensitive knowledge is withheld", text: "Datasets flagged as containing restricted ritual detail, personal data or exact locations of at-risk sites cannot be published." },
  { title: "Disagreement is kept, not erased", text: "When claims conflict, reviewers record how they relate and keep the history." },
];
