# Choosing a username

New users pick their own username instead of getting the first part of their email address. Existing users are not affected.

## Behaviour

| Who | What happens |
|---|---|
| **Existing user** (account created before this feature) | Nothing. Keeps their username, is never prompted. |
| **New user** (first Google sign-in) | Gets a provisional username from their email (`jane.doe@x.org` becomes `jane.doe`), so every feature that needs a username keeps working. On first visit to the curator app a **Choose your username** dialog opens. |

In the dialog the user can:

- **Type a new username.** A live check (about 350 ms after they stop typing) shows a spinner, then a green tick ("Available") or a red message explaining why not.
- **Keep the suggestion.** Accepts the email-derived name as their choice.
- **Decide later**, or close with the X. The dialog is hidden for the rest of the browser session and returns next session. Nothing is blocked.

## How existing users are protected

`User.username_chosen` (boolean) records whether the user has picked a name. Migration `users/0005_user_username_chosen.py` adds the column with `default=True` so **every existing row becomes `True`**, then changes the default to `False` so only accounts created afterwards start as `False`. The dialog only opens when the API reports `username_chosen: false`. If that lookup fails, the dialog is skipped and the app works as before.

## Rules

Validated by `check_username()` in `apps/users/serializers.py`, used by both the save and the availability endpoints, so they never disagree:

- 3 to 30 characters: letters, numbers, `_` and `-`.
- Stored lower-case.
- Unique **case-insensitively**: `Alice` and `alice` cannot both exist.
- A small reserved list is refused (`admin`, `root`, `system`, `support`, `moderator`, `heritagegraph`, ...).
- A user may always keep their **current** name, even a legacy one that wouldn't pass today's rules (for example one containing a dot).

## API

All endpoints require login.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/user/username/` | `{username, username_chosen}` for the signed-in user |
| `PATCH` | `/user/username/` | `{"username": "new_name"}`; saves it and sets `username_chosen=true`. `400` with a reason if invalid or taken |
| `GET` | `/user/username/check/?username=foo` | `{username, available, reason}`; throttled (`username_check`, 60/min, env `THROTTLE_USERNAME_CHECK`) |

Availability is checked again at save time, so two people racing for the same name cannot both get it (the database `unique` constraint is the final guard).

## Files

- Backend: `apps/users/models.py`, `serializers.py`, `views.py`, `urls.py`, `migrations/0005_user_username_chosen.py`
- Frontend: `heritage_graph_ui/src/components/username-gate.tsx` (mounted in `src/app/(dashboard)/layout.tsx`), `src/hooks/useUpdateUsername.ts`
- Tests: `apps/users/test_username_choice.py`

```
cd heritage_graph
DJANGO_ENV=development python manage.py test apps.users.test_username_choice
```

## Notes and limits

- The session token still carries the old username until it refreshes; the new name shows after the next session update or sign-in.
- `contributor` fields on existing contributions store the username as text. This feature never changes an existing user's username on its own, so those links stay valid. If a user later renames themselves through this flow, their older contributions will not match the new name.
