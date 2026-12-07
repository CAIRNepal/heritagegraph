import {
  ArrowRight,
  BookOpen,
  Building2,
  Columns3,
  Crown,
  Eye,
  FileUp,
  FolderKanban,
  GitMerge,
  Link2,
  LockKeyhole,
  MapPin,
  PenLine,
  QrCode,
  ScanSearch,
  Scale,
  ShieldCheck,
  SquarePen,
  UserCheck,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Journey } from "@/components/how-it-works/Journey";
import { APP_URL } from "@/lib/config";
import {
  CONTRIBUTION_MODES,
  CONTRIBUTOR_JOURNEY,
  REVIEWER_JOURNEY,
  ROLES,
  ROLE_PATHS,
  TRUST_RULES,
  type ModeIcon,
  type RoleIcon,
} from "@/lib/how-it-works";

export const metadata: Metadata = {
  title: "How it works | HeritageGraph",
  description:
    "How a record gets from someone's knowledge to the public archive: the ways to contribute, how reviewers check it, and how to become a reviewer, moderator or admin.",
};

const MODE_ICONS: Record<ModeIcon, LucideIcon> = {
  form: PenLine,
  improve: SquarePen,
  link: Link2,
  duplicate: GitMerge,
  dataset: FileUp,
  qr: QrCode,
  project: FolderKanban,
};

const ROLE_ICONS: Record<RoleIcon, LucideIcon> = {
  visitor: Eye,
  contributor: PenLine,
  reviewer: ScanSearch,
  expert: Scale,
  curator: UserCheck,
  moderator: ShieldCheck,
  admin: Crown,
};

const PATH_ICONS: Record<string, LucideIcon> = {
  reviewer: ScanSearch,
  moderator: ShieldCheck,
  admin: Crown,
};

const MODERATION_QUEUES: { icon: LucideIcon; title: string; text: string; href: string }[] = [
  {
    icon: FileUp,
    title: "Dataset uploads",
    text: "Read the validation report, check licence, labels and duplicates, then approve or reject with a reason.",
    href: `${APP_URL}/moderation`,
  },
  {
    icon: MapPin,
    title: "Site notes from QR codes",
    text: "Read a visitor's note and promote it into a draft record, or decline it.",
    href: `${APP_URL}/curation/qr-contributions`,
  },
  {
    icon: Building2,
    title: "Ontology extensions",
    text: "Review proposals to add new kinds of records or fields, then publish the approved ones.",
    href: `${APP_URL}/curation/schema-extensions`,
  },
];

function GoLink({ href, children }: { href: string; children: React.ReactNode }) {
  const cls =
    "label-caps inline-flex items-center gap-2 text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2";
  const inner = (
    <>
      {children}
      <ArrowRight aria-hidden className="size-4" />
    </>
  );
  return href.startsWith("/") ? (
    <Link href={href} className={cls}>
      {inner}
    </Link>
  ) : (
    <a href={href} className={cls}>
      {inner}
    </a>
  );
}

export default function HowItWorksPage() {
  const reviewerRequest = `${APP_URL}/community/reviewer-request`;
  return (
    <div>
      <section className="bg-hero text-hero-foreground">
        <div className="mx-auto max-w-5xl px-5 py-14 md:px-8 md:py-20">
          <h1 className="text-display max-w-[18ch] text-balance">How HeritageGraph works</h1>
          <p className="mt-6 max-w-[60ch] font-serif text-xl text-hero-foreground/85 md:text-2xl">
            Anyone can read the archive. Anyone who signs in can add to it. Nothing becomes public until a reviewer
            has checked it against a source.
          </p>
          <nav aria-label="Where to start" className="mt-10 grid gap-px border border-white/25 bg-white/25 md:grid-cols-3">
            {[
              { icon: BookOpen, title: "I want to read", text: "Browse the published records.", href: "/explore" },
              { icon: PenLine, title: "I want to add what I know", text: "Seven ways to contribute.", href: "#ways" },
              { icon: ScanSearch, title: "I want to review", text: "How checking works, and how to join.", href: "#reviewing" },
            ].map(({ icon: Icon, title, text, href }) => {
              const inner = (
                <>
                  <Icon aria-hidden className="size-6 shrink-0 text-brand-gold" />
                  <span className="min-w-0">
                    <span className="block font-serif text-xl">{title}</span>
                    <span className="mt-0.5 block text-sm text-hero-foreground/75">{text}</span>
                  </span>
                  <ArrowRight aria-hidden className="ml-auto size-5 shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" />
                </>
              );
              const cls =
                "group flex items-center gap-4 bg-hero p-5 hover:bg-white/10 focus-visible:outline-2 focus-visible:-outline-offset-2";
              return href.startsWith("/") ? (
                <Link key={title} href={href} className={cls}>
                  {inner}
                </Link>
              ) : (
                <a key={title} href={href} className={cls}>
                  {inner}
                </a>
              );
            })}
          </nav>
        </div>
      </section>

      <div className="mx-auto max-w-5xl px-5 py-12 md:px-8 md:py-16">
        <section id="journey" aria-labelledby="journey-title" className="scroll-mt-24">
          <h2 id="journey-title" className="font-serif text-3xl md:text-4xl">
            From what you know to a public record
          </h2>
          <p className="mt-3 max-w-[65ch] font-sans text-lg text-muted-foreground">
            Follow one contribution from sign-in to publication. Pick any step to read it, or let it play.
          </p>
          <div className="mt-8">
            <Journey stages={CONTRIBUTOR_JOURNEY} label="A contribution's journey" marker="Your record" />
          </div>
        </section>

        <section id="ways" aria-labelledby="ways-title" className="mt-20 scroll-mt-24 md:mt-28">
          <h2 id="ways-title" className="font-serif text-3xl md:text-4xl">
            Seven ways to contribute
          </h2>
          <p className="mt-3 max-w-[65ch] font-sans text-lg text-muted-foreground">
            Pick the one that fits what you have. All of them end in the same review, so the standard is the same
            whichever door you use.
          </p>
          <ul className="mt-8 border-t">
            {CONTRIBUTION_MODES.map((m) => {
              const Icon = MODE_ICONS[m.icon];
              return (
                <li key={m.id} className="grid gap-4 border-b py-6 md:grid-cols-[17rem_1fr] md:gap-8">
                  <div className="flex items-start gap-4">
                    <span className="flex size-12 shrink-0 items-center justify-center border bg-surface-container text-teal-ink">
                      <Icon aria-hidden className="size-6" />
                    </span>
                    <div>
                      <h3 className="font-serif text-xl leading-7">{m.name}</h3>
                      <p
                        className={
                          m.signIn
                            ? "mt-1.5 inline-flex items-center gap-1.5 text-xs text-muted-foreground"
                            : "mt-1.5 inline-flex items-center gap-1.5 bg-brand-gold px-2 py-0.5 text-xs font-semibold text-black"
                        }
                      >
                        {m.signIn ? <LockKeyhole aria-hidden className="size-3.5" /> : <UserPlus aria-hidden className="size-3.5" />}
                        {m.signIn ? "Sign-in needed" : "No account needed"}
                      </p>
                    </div>
                  </div>
                  <div>
                    <p className="max-w-[62ch]">{m.purpose}</p>
                    <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
                      <dt className="text-muted-foreground">Suits</dt>
                      <dd>{m.suits}</dd>
                      <dt className="text-muted-foreground">You get</dt>
                      <dd>{m.outcome}</dd>
                    </dl>
                    <div className="mt-4">
                      {m.link ? (
                        <GoLink href={m.link.href}>{m.link.label}</GoLink>
                      ) : (
                        <span className="text-sm text-muted-foreground">Scan the code printed at a participating site.</span>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <section id="reviewing" aria-labelledby="reviewing-title" className="mt-20 scroll-mt-24 md:mt-28">
          <h2 id="reviewing-title" className="font-serif text-3xl md:text-4xl">
            How a reviewer checks a contribution
          </h2>
          <p className="mt-3 max-w-[65ch] font-sans text-lg text-muted-foreground">
            Reviewers are the reason you can trust a record. They work from one queue and one workspace, and every
            decision is kept in the record&rsquo;s history.
          </p>
          <div className="mt-8">
            <Journey stages={REVIEWER_JOURNEY} label="A reviewer's journey" marker="The review" />
          </div>

          <div className="mt-12 grid gap-10 md:grid-cols-[1.2fr_1fr]">
            <div>
              <h3 className="font-serif text-2xl">The review workspace</h3>
              <p className="mt-2 max-w-[55ch] text-muted-foreground">
                Three panels sit side by side, so the source, the claim and the verdict are in view together.
              </p>
              <div aria-hidden className="mt-5 grid grid-cols-3 gap-px border bg-border text-center text-sm">
                {[
                  { t: "Context", d: "Record, flags, history" },
                  { t: "Submission", d: "Proposed data, who sent it" },
                  { t: "Decision", d: "Verdict and feedback" },
                ].map(({ t, d }, i) => (
                  <div key={t} className={i === 1 ? "bg-surface-container p-4" : "bg-background p-4"}>
                    <Columns3 className="mx-auto size-5 text-teal-ink" />
                    <p className="mt-2 font-semibold">{t}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{d}</p>
                  </div>
                ))}
              </div>
              <div className="mt-4">
                <GoLink href={`${APP_URL}/curation/review`}>Open the review workspace</GoLink>
              </div>
            </div>
            <div>
              <h3 className="font-serif text-2xl">Moderators run the bulk queues</h3>
              <ul className="mt-4 flex flex-col gap-4">
                {MODERATION_QUEUES.map(({ icon: Icon, title, text, href }) => (
                  <li key={title} className="flex gap-3">
                    <Icon aria-hidden className="mt-1 size-5 shrink-0 text-teal-ink" />
                    <div>
                      <a href={href} className="font-semibold underline-offset-4 hover:underline">
                        {title}
                      </a>
                      <p className="mt-0.5 text-sm text-muted-foreground">{text}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="roles" aria-labelledby="roles-title" className="mt-20 scroll-mt-24 md:mt-28">
          <h2 id="roles-title" className="font-serif text-3xl md:text-4xl">
            Who can do what
          </h2>
          <p className="mt-3 max-w-[65ch] font-sans text-lg text-muted-foreground">
            Seven roles, each adding trust and responsibility to the one before. You can ask for the first three.
            The rest are appointed.
          </p>
          <ul className="mt-8 border-t">
            {ROLES.map((r) => {
              const Icon = ROLE_ICONS[r.icon];
              return (
                <li key={r.id} className="grid gap-4 border-b py-6 md:grid-cols-[14rem_1fr_16rem] md:gap-8">
                  <div className="flex items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center bg-primary-fill text-primary-fill-foreground">
                      <Icon aria-hidden className="size-5" />
                    </span>
                    <div>
                      <h3 className="font-serif text-xl leading-7">{r.name}</h3>
                      <p className="text-sm text-muted-foreground">{r.summary}</p>
                    </div>
                  </div>
                  <ul className="flex flex-col gap-1.5 text-sm">
                    {r.can.map((c) => (
                      <li key={c} className="flex gap-2">
                        <span aria-hidden className="mt-2 size-1.5 shrink-0 bg-brand-teal" />
                        {c}
                      </li>
                    ))}
                  </ul>
                  <div className="text-sm">
                    <p
                      className={
                        r.appointed
                          ? "inline-block border border-brand-gold px-2 py-0.5 text-xs font-semibold"
                          : "inline-block bg-brand-teal px-2 py-0.5 text-xs font-semibold text-white"
                      }
                    >
                      {r.appointed ? "Appointed" : "Open to you"}
                    </p>
                    <p className="mt-2 text-muted-foreground">{r.how}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <section id="become" aria-labelledby="become-title" className="mt-20 scroll-mt-24 md:mt-28">
          <h2 id="become-title" className="font-serif text-3xl md:text-4xl">
            Taking on more
          </h2>
          <p className="mt-3 max-w-[65ch] font-sans text-lg text-muted-foreground">
            The three paths up, and what each one asks of you.
          </p>
          <div className="mt-8 grid gap-px border bg-border lg:grid-cols-3">
            {ROLE_PATHS.map((p) => {
              const Icon = PATH_ICONS[p.id] ?? Users;
              return (
                <div key={p.id} className="flex flex-col bg-background p-6">
                  <Icon aria-hidden className="size-7 text-teal-ink" />
                  <h3 className="mt-4 font-serif text-2xl">{p.title}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">{p.intro}</p>
                  <ol className="mt-5 flex flex-1 flex-col gap-4">
                    {p.steps.map((s, i) => (
                      <li key={s.title} className="flex gap-3">
                        <span className="flex size-6 shrink-0 items-center justify-center border text-xs font-semibold">
                          {i + 1}
                        </span>
                        <div>
                          <p className="text-sm font-semibold">{s.title}</p>
                          <p className="text-sm text-muted-foreground">{s.text}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                  {p.link ? (
                    <div className="mt-6">
                      <GoLink href={p.link.href}>{p.link.label}</GoLink>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>

        <section
          id="trust"
          aria-labelledby="trust-title"
          className="mt-20 scroll-mt-24 border bg-surface-low p-6 md:mt-28 md:p-10"
        >
          <div className="flex items-center gap-3">
            <ShieldCheck aria-hidden className="size-8 text-teal-ink" />
            <h2 id="trust-title" className="font-serif text-3xl md:text-4xl">
              The rules that keep it trustworthy
            </h2>
          </div>
          <ul className="mt-8 grid gap-x-10 gap-y-6 md:grid-cols-2">
            {TRUST_RULES.map((r) => (
              <li key={r.title}>
                <p className="font-semibold">{r.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">{r.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="start-title" className="mt-20 flex flex-wrap items-center justify-between gap-6 md:mt-28">
          <div>
            <h2 id="start-title" className="font-serif text-3xl md:text-4xl">
              Ready to take part?
            </h2>
            <p className="mt-2 max-w-[50ch] text-muted-foreground">
              Start with one record you know well. A good source matters more than a long entry.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <a
              href={`${APP_URL}/contribute`}
              className="label-caps inline-flex h-11 items-center gap-2 bg-primary-fill px-5 text-primary-fill-foreground hover:bg-primary-container focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <PenLine aria-hidden className="size-4" />
              Start contributing
            </a>
            <a
              href={reviewerRequest}
              className="label-caps inline-flex h-11 items-center gap-2 border px-5 hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <ScanSearch aria-hidden className="size-4" />
              Request reviewer access
            </a>
            <Link
              href="/explore"
              className="label-caps inline-flex h-11 items-center gap-2 border px-5 hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <BookOpen aria-hidden className="size-4" />
              Browse records
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
