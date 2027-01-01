# Platform workflows: contributing, reviewing, and roles

> **Audience:** new contributors, reviewers, moderators, admins and the people who onboard them.
> **Public version:** the landing site page `/how-it-works` (animated). This file is the source of
> truth for its wording; the page content lives in `heritage_graph_landing/src/lib/how-it-works.ts`.
> Keep the two in step. Deeper technical detail: [CONTRIBUTION_FLOW.md](CONTRIBUTION_FLOW.md),
> [DATASET_UPLOAD_GUIDE.md](DATASET_UPLOAD_GUIDE.md), [DATASET_MODERATION_GUIDE.md](DATASET_MODERATION_GUIDE.md),
> [../auth/AUTH_ROLES_DEVELOPER_GUIDE.md](../auth/AUTH_ROLES_DEVELOPER_GUIDE.md).

## 1. The one-paragraph version

Anyone can read the archive. Anyone who signs in with Google can contribute. Nothing becomes public
until a reviewer accepts it, and a record with no source cannot be accepted. Accepting a record
publishes it to browse, the open API, the knowledge graph and the landing site in the same step.

## 2. A record's journey

| # | Stage | Who | What happens | Who can see it |
|---|-------|-----|--------------|----------------|
| 1 | Sign in | Contributor | Google sign-in, accept contributor terms | n/a |
| 2 | Write it up | Contributor | Ontology-driven form at `/contribute/<type>`; name a source | Only the author |
| 3 | Pending review | Platform | Row saved `pending_review`, revision #1 stored, activity logged, reviewers notified | Author and reviewers |
| 4 | Review | Reviewer | Compare to the source; accept, accept with edits, request changes, reject (reason), or escalate | Author and reviewers |
| 5 | Accepted | Reviewer | One atomic step: status `accepted`, fields applied to the record, links become accepted assertions citing the source | Ready to publish |
| 6 | Public | Platform | Projected into the public graph (Oxigraph); shows in browse, `/api/v1/cidoc/public/records/`, the landing site | Everyone |

Status vocabulary (canonical): `draft → pending_review → accepted | rejected` (plus `superseded`).
Review also uses `changes_requested` and `escalated` on the wrapper. Defined in
`apps/cidoc_data/canonical_status.py`.

Editing a published record never overwrites it. The edit is staged as a new revision; the published
version stays live. Accept applies the revision; reject restores the wrapper and the published row is
untouched. A curator rejecting a wrapper with no pending edit is a withdrawal and unpublishes the row.

## 3. Modes of contribution

All modes end in the same review standard.

| Mode | Sign-in | Page (main app) | Result |
|------|---------|-----------------|--------|
| Add a new record | Yes | `/contribute` then `/contribute/<type>` | Pending record |
| Improve an existing record | Yes | `/contribute/improve` | Staged revision |
| Connect two records | Yes | `/contribute/relationship-proposal` | Relationship claim (assertion) with source and confidence |
| Flag a duplicate | Yes | `/contribute/entity-proposal` | Proposal for reviewers; never a silent merge |
| Upload a dataset | Yes | `/contribute/dataset` | Validation report, then moderator decision |
| Scan a QR code on site | **No** | `/contribute/scan/<id>` | `PublicContribution`; a reviewer can promote it to a record draft |
| Work as a project | Yes | `/contribute/projects` | Project submissions with their own review queue (`/curation/projects-review`) |

Track your own: `/contribute/my-contributions`.

Dataset upload limits (defaults): one `.ttl` file, 20 MB, 500,000 triples, 20 uploads per day,
identical bytes refused. Datasets flagged as sensitive cannot be published in v1.

## 4. The reviewer workflow

**Queue** (`/curation/review`): four lanes. *New claims* (never reviewed), *Conflicts* (competing
assertions), *Flagged* (community concern), *Expiring* (review older than 14 days).

**Workspace:** three panels. *Context* (record, flags, history, prior reviews), *Submission*
(revision data, contributor), *Decision* (verdict, conflict resolution, feedback).

**Decisions:** Accept, Accept with edits, Request changes, Reject (reason required), Escalate (to an
expert curator).

**Conflict resolution** (`/curation/conflicts`, domain expert or above): Supersedes, Coexist,
Existing stands, Refines, Disputed.

**Moderator queues:** dataset uploads `/moderation` (see the moderation guide; you cannot approve your
own submission), QR site notes `/curation/qr-contributions`, ontology extensions
`/curation/schema-extensions` (draft, submitted, approved, published).

## 5. Roles

| Role | Can do | How you get it |
|------|--------|----------------|
| Visitor | Browse, search, use the API, leave a QR site note | Nothing |
| Contributor | Submit, edit and track own work, propose links/duplicates, upload datasets, run projects | Sign in, accept terms |
| Community reviewer | Work the queue; accept / request changes / reject / escalate | Reviewer request, approved by staff or an expert curator |
| Domain expert | Plus override confidence, resolve conflicts, moderate datasets | Assigned by an expert curator |
| Expert curator | Plus assign reviewer roles, decide escalations, withdraw records | Assigned by an admin or another curator |
| Moderator | Approve/reject datasets, retry imports, manage schema extensions | Automatic with domain expert / expert curator, or granted by an admin |
| Admin | Everything, plus users, roles, deployment | Appointed by CAIR-Nepal; no application |

Code mapping: contributor = authenticated user; reviewer personas = `ReviewerRole.role`
(`community_reviewer`, `domain_expert`, `expert_curator`); moderator = Django group `Moderators`;
admin = `is_staff` / `is_superuser`. Backend permission classes check `is_staff` and `ReviewerRole`,
**not** groups; the UI uses groups too, so keep them in step (roles developer guide, section 2.5).

## 6. How to become...

### A reviewer
1. Sign in.
2. Open `/community/reviewer-request` in the main app and add a short note (background, interests).
   The API is `POST /api/v1/data/reviewer-applications/`; `GET .../mine/` shows status; the applicant
   can withdraw.
3. Staff approve in Django admin (model `ReviewerApplication`), or an expert curator assigns a role.
4. A `ReviewerRole` is created (default `community_reviewer`) with expertise areas, and the user is
   added to the `Reviewers` group.

### A moderator
Not self-service. An expert curator (or admin) assigns `domain_expert` or `expert_curator` on
`/platform-admin/users` (`POST /api/v1/data/reviewer-roles/assign/`). That adds the user to `Reviewers`
and `Moderators`. Assigning `community_reviewer` removes `Moderators`. An admin can also add the
`Moderators` group directly.

Removing a role on the same page (`POST /api/v1/data/reviewer-roles/<id>/revoke/`) switches it off and
takes the person out of both groups; the role stays on record and can be restored. The API refuses to
lower or remove your own role, or the role of the only active expert curator.

### An admin
Not self-service, and there is no application form. An existing admin sets `is_staff` in Django admin
or creates a superuser, then runs the setup command so the groups and role exist:

```bash
python manage.py createsuperuser                  # new superuser
python manage.py setup_roles                      # create Contributors / Reviewers / Moderators groups
python manage.py setup_roles --assign-superuser   # superusers: Moderators group + expert_curator role
```

## 7. Rules that keep it trustworthy

- Nothing is public until accepted; pending, rejected and withdrawn rows stay out of browse, the API
  and the graph.
- A record that names no source (`source` or `source_citation`) cannot be accepted.
- Edits to published records are staged, never in place.
- Sensitive datasets are withheld.
- Conflicts are resolved by relationship, with history kept.
- Anonymous readers see accepted assertions only (`docs/adr/0001-two-read-contracts.md`).

## 8. Where each piece lives

| Piece | Location |
|-------|----------|
| Public explainer page | `heritage_graph_landing/src/app/how-it-works/page.tsx` |
| Page content (stages, modes, roles) | `heritage_graph_landing/src/lib/how-it-works.ts` |
| Animated walkthrough | `heritage_graph_landing/src/components/how-it-works/Journey.tsx` |
| Review model and decisions | `apps/heritage_data/models.py`, `views.py` |
| Role assignment | `ReviewerRoleViewSet.assign` in `apps/heritage_data/views.py` |
| Reviewer applications | `ReviewerApplication`, `ReviewerApplicationViewSet` |
| Groups command | `apps/heritage_data/management/commands/setup_roles.py` |

## 9. Known gaps

- Reviewer approval is a staff action in Django admin; there is no in-app approval screen for
  applications yet.
- Unpublishing a dataset is an ops command, not a button.
- The QR entry on the explainer page has no link because each printed code carries its own record id.
