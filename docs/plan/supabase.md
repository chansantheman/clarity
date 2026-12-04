# Supabase — Local-First Backend Philosophy and Implementation Plan

This document is the backend companion to [`00-PHASES.md`](./00-PHASES.md). It explains not only
what to save in Supabase, but why each piece exists, what must remain derived, how local Docker
fits into the workflow, and what still requires a hosted staging project.

The master plan is authoritative when this document conflicts with an older lane draft. In
particular, the canonical activity mode is `'scripture'`, not `'bible'` (`docs/plan/00-PHASES.md:42-44`),
and scripture sessions do **not** contribute to the speaking score (`docs/plan/00-PHASES.md:59-60`).

---

## 1. Executive decision

Use this environment progression:

```text
Supabase Local / Docker
        ↓
Hosted Supabase staging
        ↓
Real-device and hosted-auth verification
        ↓
Hosted Supabase production
```

The database schema is developed locally, committed as migrations, and promoted to hosted
projects. The Docker database itself is never uploaded. The deployable artifact is the reviewed
migration history, not a Docker volume.

This is the workflow Supabase documents: `supabase init` creates a version-controlled `supabase/`
directory; migrations and seed data rebuild the local database; `supabase db push` applies pending
migrations to a linked remote project ([Supabase local workflow](https://supabase.com/docs/guides/local-development/cli-workflows),
[Supabase database migrations](https://supabase.com/docs/guides/local-development/database-migrations)).

The app remains local-first:

- MMKV is the UI source of truth.
- The app works without an account and without a network.
- Supabase is a synchronized copy, multi-device merge target, and recovery layer.
- No render path waits for Supabase.
- A failed sync never blocks reading scripture.

This preserves the architecture already chosen in the master plan (`docs/plan/00-PHASES.md:175-183`)
and the existing MMKV/session-store design (`services/session-history.ts`, `services/kv.ts`).

---

## 2. Current state: what exists and what does not

### 2.1 Local metrics are substantially implemented

The app already has a real local metrics model:

- `types/history.ts` defines `SessionRecord`, `WordStat`, `InflightSession`, raw word counts,
  pauses, speaking measures, and the `'scripture'` mode.
- `lib/score.ts` contains the single eligibility and score definition. Scripture is excluded from
  speaking scores there.
- `lib/stats.ts` derives streaks, daily-goal progress, weekly history, skill profiles, trends,
  totals, best sessions, and word mastery.
- `app/(tabs)/analytics.tsx` renders Week, Month, and All Time views, skills, practice effort,
  sessions, streak, words mastered, lexicon discoveries, completed chapters, and badges.
- `services/bible-progress.ts` persists verse coverage locally.
- `services/lexicon.ts` persists discoveries locally.
- `services/badges.ts` persists only badge-ceremony acknowledgement; earned-ness is derived.
- `lib/settings.ts` persists user-controlled local settings such as daily goal, translation,
  auto-continue, teleprompter size, and lexicon marking.

Therefore:

> **Local user metrics: substantially complete. Cloud metrics and cross-device reconciliation:
> not implemented yet.**

There is currently no Supabase client, no `supabase/` directory, no sync queue, no profile table,
and no hosted merge implementation in this worktree. The next backend phase must connect the
existing local model rather than replace it.

### 2.2 The metrics boundary

Do not create a broad `user_metrics` table. Scores and summaries are projections of raw data:

```text
raw records + raw progress + settings
                 ↓
       lib/score.ts and lib/stats.ts
                 ↓
        scores, streaks, trends, cards
```

A persisted projection becomes stale when the score definition changes, when two devices merge,
or when an older app version writes a different measure. The existing history contract explicitly
keeps raw measures and omits persisted scores (`types/history.ts`). Preserve that rule in Supabase.

---

## 3. Product philosophy

### 3.1 Local-first means no account wall

A person should be able to open the app, read scripture, and build history without signing in.
Sign-in is an account capability, not a prerequisite for reading.

Prompt for an account only when the user reaches for something that benefits from one:

- Continue on another device.
- Restore cloud history.
- Use shared progress with Holy Scroll.
- Restore a purchase if monetization is ever added.
- Enable a future account-dependent feature.

This is the auth recommendation in the backend plan (`docs/plan/04-backend-shipping.md:117-169`).
Do not create anonymous Supabase accounts for every install; anonymous local data should remain
local until the user explicitly chooses an account (`docs/plan/04-backend-shipping.md:559-568`).

### 3.2 Supabase is not the source of truth for the reading surface

The Bible tab, chapter screen, progress ring, and session route must render from local state. A
network request may update the local state, but a network request must never be required to render
it.

Why:

- Reading happens offline.
- Speech recognition is already a timing-sensitive native flow.
- A slow backend must not interrupt a chapter.
- Local MMKV gives `useSyncExternalStore` synchronous snapshots.
- The existing stores already use write-then-verify and stable snapshot identity.

### 3.3 Store events or mergeable state, not convenient counters

A counter is usually not mergeable:

```text
Phone offline:   repeat_count = 1
Tablet offline:  repeat_count = 1
MAX(1, 1) = 1    ← one completion disappeared
```

Use an append-only completion event with a client-generated idempotency key. The count is then
`count(*)`, and a retried event is harmless. This correction is already recorded in the backend
plan (`docs/plan/04-backend-shipping.md:430-495`).

Likewise, do not sync `current_streak`. Sync a set of activity days and derive the streak using
the same calendar logic already in `lib/stats.ts` (`docs/plan/04-backend-shipping.md:496-520`).

### 3.4 Score the scripture, not the person

Supabase must not become a leaderboard or a surveillance system. The product's finite things are
what the person spoke:

- Chapters spoken.
- Verses covered.
- Books completed.
- Words discovered.
- Raw speaking measures for the Practice corpus.

Do not add cloud ranks, XP, public streaks, comparative scores, or a hidden engagement score. The
finite-denominator rule is binding (`docs/plan/06-design-philosophy.md:112-151`).

### 3.5 Data minimization is a feature

The app does not need a cloud copy of everything it can observe.

Save what is needed for:

- Account identity.
- Multi-device continuity.
- User-requested settings.
- Reading history.
- Scripture progress.
- Explicitly earned discoveries.
- Notifications, if enabled.

Do not save by default:

- Raw audio recordings.
- Waveform samples.
- Full freestyle transcripts.
- Apple authorization tokens.
- Device fingerprints.
- Advertising identifiers.
- Contacts.
- Location history.
- A copied IP-address history.
- Derived scores or analytics buckets.

The existing history type deliberately drops audio URIs, per-word arrays, and waveforms from the
persisted session record (`types/history.ts`). Keep that boundary unless the owner explicitly
chooses a cloud recording feature.

---

## 4. Environment strategy

### 4.1 Local Docker

Local Supabase is for development and automated tests. Supabase documents that the local stack is
not production-hardened: it has no TLS, default credentials, and must not be exposed to external
traffic ([local workflow](https://supabase.com/docs/guides/local-development/cli-workflows)).

Recommended repository shape:

```text
supabase/
  config.toml
  migrations/
  seed.sql
```

Commit `config.toml`, migrations, and seed data. Do not commit `.temp/`, `.branches/`, generated
secrets, or personal data. Supabase documents these commit boundaries in the local workflow guide.

Initial setup:

```bash
bunx supabase init
bunx supabase start
```

The project uses Bun for scripts (`package.json`), so `bunx supabase` is the package-runner form
when the CLI is installed through the project toolchain. If the CLI is installed globally, use the
corresponding `supabase` command from the official guide.

Local reset is the reproducibility gate:

```bash
bunx supabase db reset
bun test
```

`db reset` must destroy and recreate the local database from migrations and seed data. A developer
who clones the repository should be able to reach the same schema without clicking through the
Dashboard.

### 4.2 Hosted staging

Create a separate hosted staging project before the backend is considered complete. Do not wait
until production to discover that OAuth, hosted RLS, EAS networking, or token refresh differs from
local Docker.

Placeholders are intentional:

```text
STAGING_PROJECT_REF_TBD
STAGING_SUPABASE_URL_TBD
STAGING_SUPABASE_PUBLISHABLE_KEY_TBD
```

The app's public environment names are already represented in `.env.example`:

```text
EXPO_PUBLIC_SUPABASE_URL=
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
```

The publishable key is allowed in the app bundle; a service-role key is not. Never put
`SUPABASE_SERVICE_ROLE_KEY_TBD` in an `EXPO_PUBLIC_*` variable. Service-role operations belong in
trusted server code or Supabase Edge Functions, never in React Native code. This boundary is also
spelled out in the backend plan (`docs/plan/04-backend-shipping.md:334-347`).

### 4.3 Hosted production

Production gets the same reviewed migrations that passed local and staging verification. It does
not get a hand-edited Dashboard schema and it does not get local seed data.

Placeholder:

```text
PRODUCTION_PROJECT_REF_TBD
```

Supabase recommends separate staging and production projects with migration deployment through
CI/CD ([Managing environments](https://supabase.com/docs/guides/deployment/managing-environments)).

---

## 5. Configuration and secrets

### 5.1 App-visible values

These may be present in the app bundle because they identify a backend, not authorize its full
administration:

```text
EXPO_PUBLIC_SUPABASE_URL
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
```

The app still relies on RLS. A public key is not a substitute for authorization policies.

### 5.2 Server-only values

These must never be imported by `app/`, `components/`, `hooks/`, or client-side `services/`:

```text
SUPABASE_SERVICE_ROLE_KEY_TBD
SUPABASE_DB_PASSWORD_TBD
SUPABASE_ACCESS_TOKEN_TBD
```

Use them only in a trusted migration/deployment environment, CI, Edge Function, or existing
server-route boundary. Never print them in logs, include them in a seed file, or store them in
`supabase/config.toml` as literals.

### 5.3 Per-environment separation

Use separate values for local, staging, and production. The app variant system already distinguishes
development, preview, and production through `APP_VARIANT` (`app.config.ts`). Supabase credentials
must follow that separation rather than being selected by a hardcoded URL.

---

## 6. Proposed data model

The following tables are the minimal cloud model. Tables marked **PROPOSED** are recommendations
for the implementation phase, not claims that they already exist.

### 6.1 `auth.users` — Supabase-owned identity

Supabase Auth owns the authentication identity. Do not mirror every Auth field into a public table.
The application uses the Supabase user ID as the owner key for every private row.

Apple sign-in flow:

1. Request Apple email and full name.
2. Exchange the Apple credential for a Supabase session.
3. Immediately copy the returned display name into `profiles` if it is non-empty.
4. Treat the profile row as the editable application value thereafter.
5. Never store the Apple authorization code or identity token in `public` tables.

The native exchange shape is specified in the backend plan (`docs/plan/04-backend-shipping.md:193-220`),
and Apple documents the first-time profile-property behavior in its WWDC22 guidance:
[Enhance your Sign in with Apple experience](https://developer.apple.com/videos/play/wwdc2022/10122/).

### 6.2 `profiles` — application identity

**PROPOSED:**

```sql
create table public.profiles (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  display_name  text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
```

Why only this:

- Apple name is an onboarding input, not a complete user model.
- The user may change the name later.
- Email remains canonical in `auth.users`.
- A separate profile row gives RLS a clean application boundary.
- `on delete cascade` supports real in-app account deletion.

Do not add date of birth, gender, address, phone, contacts, location, advertising ID, or a device
fingerprint. There is no product requirement for them.

### 6.3 `user_settings` — preferences, not metrics

The current local settings model is in `lib/settings.ts`. Sync only settings a person deliberately
controls:

```sql
create table public.user_settings (
  user_id              uuid primary key references auth.users(id) on delete cascade,
  goal_unit            text not null,
  daily_goal_minutes   integer not null,
  daily_goal_chapters  integer not null,
  active_translation   text not null,
  auto_continue        boolean not null,
  mark_lexicon_words   boolean not null,
  reminder_hour        integer,
  updated_at_ms        bigint not null,
  server_updated_at    timestamptz not null default now()
);
```

**PROPOSED constraints:**

- `goal_unit` is `minutes` or `chapters`.
- `daily_goal_minutes` follows the local setting bounds in `lib/settings.ts`.
- `daily_goal_chapters` follows the local setting bounds in `lib/settings.ts`.
- `reminder_hour` is absent/null until notifications are enabled and the user chooses a time.
- `updated_at_ms` is the client-side last-writer-wins value.
- `server_updated_at` is the server ordering value and must not be replaced by a device clock.

Do not sync `previewAllBadges`; it is a development-only setting in `lib/settings.ts`.

### 6.4 `devices` — notification and session endpoints

**PROPOSED:**

```sql
create table public.devices (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users(id) on delete cascade,
  push_token          text not null,
  platform            text not null,
  app_id              text not null,
  app_version         text,
  last_seen_at        timestamptz,
  created_at          timestamptz not null default now(),
  server_updated_at   timestamptz not null default now(),
  unique (user_id, push_token)
);
```

Why:

- One account may have multiple phones/tablets.
- Push tokens rotate.
- A device row is a delivery target, not a permanent identity.
- `app_id` leaves room for the Speak the Bible / Holy Scroll relationship without merging
  unrelated installations.

Do not use this table to build a fingerprint or infer a person’s identity.

### 6.5 `session_records` — raw activity

This mirrors `SessionRecord` from `types/history.ts` and the plan’s raw-measure rule.

**PROPOSED:**

```sql
create table public.session_records (
  user_id             uuid not null references auth.users(id) on delete cascade,
  client_id           uuid not null,
  mode                text not null,
  passage_id          text,
  topic_id            text,
  content_title      text,
  duration_ms         integer not null,
  accuracy            real not null,
  fluency             real not null,
  completeness        real not null,
  intonation          real not null,
  pace_wpm            real not null,
  target_wpm          real not null,
  filler_count        integer not null,
  spoken_words        integer,
  pause_count         integer,
  longest_pause_ms    integer,
  source              text not null,
  word_counts        jsonb not null,
  challenging_words  jsonb not null,
  ended_reason        text not null,
  completed_at_ms     bigint not null,
  tz_offset_minutes   integer not null,
  app_version         text,
  server_updated_at   timestamptz not null default now(),
  primary key (user_id, client_id)
);
```

**PROPOSED validation:**

- `mode` includes `passage`, `drill`, `freestyle`, and `scripture`.
- `ended_reason` matches the existing `SessionEndedReason` union.
- `source` is `azure` or `live`.
- `word_counts` contains raw counts only.
- `challenging_words` is a bounded list copied from the current record shape.
- `client_id` is generated when the operation is enqueued, not when it is sent.

Do not add `overall_score`, `skill_profile`, `streak`, or weekly totals. They are derived by
`lib/score.ts` and `lib/stats.ts`.

Scripture records remain in history for minutes, sessions, streaks, and Bible activity, but
`lib/score.ts` excludes them from the speaking score. This prevents KJV/BSB reading from poisoning
the Practice pronunciation baseline.

### 6.6 `reading_progress` — monotonic chapter state

The local Bible progress record contains a furthest verse and a verse coverage bitmap
(`lib/bible/progress-schema.ts`). The server must preserve both.

**PROPOSED:**

```sql
create table public.reading_progress (
  user_id          uuid not null references auth.users(id) on delete cascade,
  translation      text not null,
  book_id          integer not null,
  chapter          integer not null,
  furthest_verse   integer not null default 0,
  coverage_hex     text not null default '',
  completed        boolean not null default false,
  last_read_at_ms  bigint,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, translation, book_id, chapter)
);
```

Why `coverage_hex` is required:

```text
Phone:  verses 1–10 read
Tablet: verses 20–30 read
```

A server storing only `furthest_verse = 30` incorrectly implies that verses 11–19 were read.
The local bitmap is the exact representation of what was covered, so the cloud model must preserve
it rather than compress it into a misleading percentage or maximum.

Merge rules:

```text
furthest_verse = MAX(local, remote)
coverage_hex   = bitwise OR(local, remote)
completed      = local.completed OR remote.completed
last_read_at   = MAX(local, remote) for display only
```

The SQL/RPC implementation of hex OR is **UNVERIFIED:** until tested against the chosen Postgres
function implementation. A simpler alternative is an append-only `verse_completions` event table,
but it is larger and needs its own idempotency key. Do not implement a lossy `MAX`-only progress row.

### 6.7 `chapter_completions` — append-only reads

**PROPOSED:**

```sql
create table public.chapter_completions (
  user_id          uuid not null references auth.users(id) on delete cascade,
  client_id        uuid not null,
  translation      text not null,
  book_id          integer not null,
  chapter          integer not null,
  completed_at_ms  bigint not null,
  local_date       date not null,
  duration_ms      integer not null,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, client_id)
);
```

Never update an existing completion. A repeat count is derived:

```sql
select count(*)
from public.chapter_completions
where user_id = AUTH_USER_ID_TBD
  and translation = TRANSLATION_CODE_TBD
  and book_id = BOOK_ID_TBD
  and chapter = CHAPTER_NUMBER_TBD;
```

The placeholders in that query are deliberate: no user, translation, book, or chapter identifier
should be fabricated in planning text.

### 6.8 `activity_days` — a mergeable set

**PROPOSED:**

```sql
create table public.activity_days (
  user_id     uuid not null references auth.users(id) on delete cascade,
  local_date  date not null,
  primary key (user_id, local_date)
);
```

The device derives `local_date` from the session timestamp plus its snapshotted
`tzOffsetMinutes`, matching `lib/stats.ts`. The server stores the resulting calendar date; it does
not reinterpret the instant in the server’s timezone.

A streak is computed from the set. Never store `current_streak` as authoritative state.

### 6.9 `lexicon_discoveries` — earned discoveries

The local discovery store stores when and where a word was discovered and derives word metadata
from the generated lexicon (`lib/lexicon/discovery-store.ts`).

**PROPOSED:**

```sql
create table public.lexicon_discoveries (
  user_id                 uuid not null references auth.users(id) on delete cascade,
  translation             text not null,
  term                    text not null,
  category                text not null,
  first_seen_book_id      integer not null,
  first_seen_chapter      integer not null,
  first_seen_verse        integer not null,
  first_seen_at_ms        bigint not null,
  server_updated_at       timestamptz not null default now(),
  primary key (user_id, translation, category, term)
);
```

The unique key makes discovery idempotent. Re-reading a chapter does not create a duplicate.

Do not copy rarity, occurrence count, gloss, or artwork into the user row. Those are catalog
properties and belong to the app’s canonical lexicon data.

### 6.10 Word mastery — unresolved decision

The local `WordStat` aggregate drives Words to Master, Words Mastered, recommendations, and the
future Hard Names drill. Its fields include `seen`, `clean`, `mispronounced`, `omitted`,
`cleanStreak`, `everMissed`, `firstSeenAt`, and `lastSeenAt` (`types/history.ts`).

These aggregates are not safely mergeable:

```text
Phone:  cleanStreak = 4
Tablet: cleanStreak = 2
MAX(4, 2) is not necessarily the correct result.
```

The correct cross-device design is an append-only raw assessment event.

**PROPOSED:**

```sql
create table public.word_assessments (
  user_id            uuid not null references auth.users(id) on delete cascade,
  client_id          uuid not null,
  session_client_id  uuid not null,
  translation        text,
  normalized_word    text not null,
  verdict            text not null,
  score              real,
  assessed_at_ms     bigint not null,
  server_updated_at  timestamptz not null default now(),
  primary key (user_id, client_id)
);
```

Then derive `WordStat` from the event set using one deterministic ordering rule.

There are two acceptable product choices:

1. **Cross-device mastery:** add the event log and test its volume, privacy, and merge behavior.
2. **Local-only mastery:** do not sync it, and clearly treat Words Mastered / Hard Names as device
   local until a later phase.

Recommendation: do not silently sync an aggregate that cannot merge correctly. Decide this before
implementing the sync queue. This is the largest unresolved data-model question in the current
backend plan.

### 6.11 Badge acknowledgement — optional UX state

Badge earned-ness is correctly derived from records and Bible progress. The local award store only
remembers whether a ceremony was acknowledged (`lib/badges/award-store.ts`).

Do not sync `earned = true` as if it were primary data. If a second-device ceremony must not replay,
add an optional acknowledgement event later. It is not required for the first sync seam.

---

## 7. Row ownership and RLS

Every private row is owned by `auth.uid()`.

Use separate policies per table and operation. Do not use one broad `FOR ALL` policy on append-only
logs. The backend plan explicitly rejects that because it grants more mutation power than an event
log needs (`docs/plan/04-backend-shipping.md:693-769`).

### 7.1 General rules

- `SELECT`: only rows where `user_id = (select auth.uid())`.
- `INSERT`: only rows where `user_id = (select auth.uid())`.
- `UPDATE`: only tables that genuinely support updates, such as `profiles`, `user_settings`, and
  monotonic `reading_progress`.
- `DELETE`: only user-owned mutable rows, and only where product deletion requires it.
- `chapter_completions`: insert and select; no client update or delete.
- `activity_days`: insert and select; no client update or delete.
- `word_assessments`: insert and select; no client update or delete.
- `devices`: user-owned insert/select/update/delete, with token rotation.

### 7.2 Server-side merge functions

A client must not be able to submit a lower progress value and erase history. The merge endpoint
must enforce:

```text
new furthest verse >= old furthest verse
new coverage = old coverage OR incoming coverage
completed can change false → true, never true → false
```

The backend plan calls for a `sync_progress()` function and server-side monotonic merging
(`docs/plan/04-backend-shipping.md:430-495`, `docs/plan/04-backend-shipping.md:817-871`). Its exact
SQL is not final until the coverage representation is finalized.

### 7.3 Adversarial RLS test

This test is mandatory, not optional:

```text
Sign in as User A.
Attempt to read User B's session, progress, completion, settings, and device rows.
Expect zero rows and rejected writes.
Attempt to update/delete an append-only completion.
Expect rejection.
```

Run this against both local Docker and hosted staging. A local pass alone is insufficient because
hosted configuration can drift.

---

## 8. Sync protocol

### 8.1 MMKV queue namespaces

The queue follows the existing padded-key discipline: lexicographic key order equals chronological
order. The backend plan proposes:

```text
sync/<paddedEnqueuedAtMs>/<paddedSeq>
dead/<paddedEnqueuedAtMs>/<paddedSeq>
meta/syncOwnerUserId
meta/syncCursor
```

The queue must be local and synchronous at the storage boundary. It must not import React into
`lib/`; MMKV-dependent queue code belongs in `services/`, matching the purity rule in
`AGENTS.md` and the existing store split.

### 8.2 Operation identity

Every network operation gets a client-generated idempotency key before it is enqueued:

```text
client_id = UUID_TBD
```

Do not generate the key at send time. A crash between server commit and local queue deletion must
replay the same operation and become a no-op.

Operation categories:

```text
progress       monotonic merge
completion     append-only insert
session        idempotent record insert
_discovery     idempotent discovery insert
settings       last-writer-wins
activity_day   set insert
word_assessment append-only insert, if enabled
```

The operation names are a proposed client protocol. They must map one-to-one to server constraints.

### 8.3 Retry policy

The backend plan proposes exponential backoff with full jitter:

```text
BASE          = 2,000 ms
CAP           = 5 minutes
MAX_ATTEMPTS  = 8
```

Source: `docs/plan/04-backend-shipping.md:386-428`.

Classification:

| Failure | Action |
|---|---|
| Offline, timeout, 5xx, 429 | Retry with backoff; honor `Retry-After` where available. |
| 401/403 | Pause the queue and refresh/authenticate; do not burn an attempt. |
| 400/422 | Move to `dead/`; retrying a malformed operation cannot repair it. |
| RLS denial | Move to `dead/`; this indicates an ownership bug. |
| Attempts exhausted | Move to `dead/`; show a quiet retry affordance, never block reading. |

Drain triggers:

- App foreground.
- After a session is recorded.
- After a chapter completion is recorded.
- Network regain only if a connectivity dependency is intentionally added later.

Do not add background execution merely to sync reading history. The current plan intentionally
prefers foreground sync and avoids an unnecessary native dependency (`docs/plan/04-backend-shipping.md:386-428`).

### 8.4 Queue ordering

Drain serially, not with `Promise.all`.

Required ordering for a chapter completion:

```text
progress merge → session record → chapter completion → discovery events
```

The exact ordering may be relaxed once every operation is independently idempotent, but the first
implementation should remain serial because it is easier to reason about and debug.

### 8.5 First login merge

The first-login sequence must be safe to kill after every step:

```text
0. Read meta/syncOwnerUserId.
1. If anonymous, enqueue all local syncable data.
2. If same user, resume normal merge.
3. If a different user, stop and ask before mixing data.
4. Persist the new sync owner before the first network call.
5. Drain local operations upward using merge/insert semantics.
6. Pull remote data downward.
7. Merge remote data into MMKV using MAX/OR/set rules.
8. Persist syncCursor only after the merged state is committed locally.
```

Never use “remote wins” or “local wins” for the first merge. The goal is the union of both histories.
The backend plan defines this as the highest-risk data-loss boundary (`docs/plan/04-backend-shipping.md:520-568`).

### 8.6 Account switching

If the device has a non-null owner different from the account signing in, do not silently merge.
Present a plain-language choice:

```text
This device has reading progress from another account.
Keep this device's progress and add it to the new account,
or replace it with the new account's cloud progress?
```

The destructive choice must not be the default. A shared family device must not silently combine
people’s reading histories.

---

## 9. Authentication and account lifecycle

### 9.1 Apple sign-in

The plan uses native Apple authentication on iOS and requires `expo-apple-authentication` plus
`ios.usesAppleSignIn: true`; the Expo v57 details are recorded in the backend plan
(`docs/plan/04-backend-shipping.md:170-190`). This is a native/config-plugin change and requires a
new development build.

The app should request:

- Email.
- Full name.

On successful first authorization:

- Create/upsert the `profiles` row.
- Persist a non-empty display name immediately.
- Treat the profile as editable afterward.
- Keep email canonical in Supabase Auth.

A private-relay email is still an account identifier, not permission to infer a real email address.
Do not attempt identity enrichment.

### 9.2 Supabase client storage

React Native has no browser `localStorage`. The backend plan recommends a Supabase storage adapter
backed by the existing MMKV layer, with `detectSessionInUrl: false` and foreground token refresh
(`docs/plan/04-backend-shipping.md:232-327`).

The exact MMKV encryption constructor option remains `UNVERIFIED:` until checked against the
installed `react-native-mmkv` types. Do not write that option from memory.

### 9.3 Account deletion

Account deletion is real deletion, not a flag. It must:

1. Delete the Supabase Auth user.
2. Cascade application rows owned by that user.
3. Revoke the Apple credential through the trusted server path.
4. Clear local MMKV identity, synced data, pending queue entries, and local profile state.

The exact Apple revocation endpoint and whether the installed Expo package exposes a helper remain
`UNVERIFIED:` in the backend plan (`docs/plan/04-backend-shipping.md:150-168`). Verify before
implementation.

### 9.4 Privacy surface

The privacy policy and App Store disclosures must describe the actual data flow, including Azure
pronunciation assessment and any Supabase-stored account/progress data. The backend plan calls out
recorded audio being sent to Microsoft as a collection disclosure (`docs/plan/00-PHASES.md:61-65`,
`docs/plan/04-backend-shipping.md:1315-1455`).

Do not claim “no data collected” if the user opts into an account or sends audio for pronunciation
assessment.

---

## 10. What is complete versus backend-pending

| Area | Local status | Supabase status |
|---|---|---|
| Raw session history | Implemented in `types/history.ts` and `services/session-history.ts` | Migration/client/queue pending |
| Speaking score | Derived in `lib/score.ts` | Must remain derived |
| Analytics summaries | Implemented in `lib/stats.ts` and Analytics screen | Recompute after sync |
| Daily goals | Implemented locally in `lib/settings.ts` and `lib/stats.ts` | Settings sync pending |
| Bible verse coverage | Implemented locally with bitmap progress | Coverage-preserving server shape pending |
| Chapter completions | Local history/progress behavior exists | Append-only server table pending |
| Streaks | Derived locally with timezone snapshots | Activity-day sync pending |
| Lexicon discoveries | Local discovery store implemented | Discovery sync pending |
| Badges | Earned state derived; acknowledgement local | Optional acknowledgement sync |
| Word mastery | Local aggregates implemented | Cross-device event model unresolved |
| Profiles | Not implemented | Pending Auth phase |
| Devices/notifications | Notification phase pending | Device table pending |
| Supabase migrations | No `supabase/` directory yet | Pending Phase 12 |
| Hosted auth | Not verified | Requires staging project and device testing |

The phrase “user metrics are complete” must therefore be qualified:

> The local calculation and display layer is substantially complete. The cloud persistence,
> identity, synchronization, merge, deletion, and hosted verification layers are not complete.

---

## 11. Testing strategy

### 11.1 Pure local tests

Run the existing pure tests with:

```bash
bun test
```

Add `scripts/test-sync.ts` for queue and merge behavior. Keep pure merge functions free of React,
`react-native`, and services so Bun can execute them directly.

Minimum pure cases:

1. Duplicate completion delivery is idempotent.
2. Two distinct completion IDs produce a repeat count of two.
3. Progress frontier uses MAX.
4. Progress bitmap uses OR.
5. Completed is monotonic false → true.
6. Activity days union correctly.
7. A malformed operation enters `dead/`.
8. A newer local operation survives restart.
9. A different account stops the merge.
10. Word assessment ordering is deterministic if that feature is enabled.

### 11.2 Local Docker database tests

```bash
bunx supabase db reset
bunx supabase gen types typescript --local > database.types.ts
bun test
```

Review generated migrations before committing. Supabase warns that schema diffs can include noisy
grants or extension statements; remove only statements that are unnecessary after review, and keep
the migration reproducible ([database migrations](https://supabase.com/docs/guides/local-development/database-migrations)).

Test with at least two seeded users, but use synthetic IDs and synthetic reading data. Never seed
real Apple emails, real private-relay addresses, real audio, or production history.

### 11.3 Hosted staging tests

Use a real staging project and a development build for:

- Apple sign-in.
- Google sign-in, because the master plan settles both providers for both platforms
  (`docs/plan/00-PHASES.md:372-380`).
- Cold-start session restoration.
- Foreground refresh.
- Account deletion.
- RLS adversarial checks.
- Two real devices reading offline and converging.
- Local anonymous history merging into an existing account.
- Account switching.

A simulator can test layout and mocked flows. It cannot be reported as proof of live speech
recognition; the repository instructions explicitly distinguish device-only speech verification
(`AGENTS.md`).

### 11.4 Production gate

Before production:

```bash
bunx supabase db push --dry-run
bunx supabase migration list
```

Then deploy through the reviewed production process. Never use `db reset --linked` or
`--include-seed` against production. Supabase documents linked reset as destructive and seed data as
for development/staging only ([Supabase local workflow](https://supabase.com/docs/guides/local-development/cli-workflows)).

---

## 12. Deployment workflow

### 12.1 Daily local loop

```text
1. Start Docker/Supabase Local.
2. Edit a migration or schema source.
3. Reset the local database.
4. Run pure tests and database tests.
5. Run the app against local credentials.
6. Inspect RLS and merge behavior.
7. Commit migration, seed, and generated types together when applicable.
```

Do not make an unrecorded Dashboard change and assume the next migration will discover it. The
migration files are the reviewable history.

### 12.2 Promote to staging

```bash
bunx supabase login
bunx supabase link --project-ref STAGING_PROJECT_REF_TBD
bunx supabase db push --dry-run
bunx supabase db push
```

Run staging smoke tests before changing production. Keep staging data disposable; do not use
`db reset --linked` unless the linked project is explicitly disposable.

### 12.3 Promote to production

Prefer CI/CD with protected environment secrets:

```text
SUPABASE_ACCESS_TOKEN_TBD
PRODUCTION_PROJECT_REF_TBD
SUPABASE_DB_PASSWORD_TBD
```

The release process applies only migration files that are not already recorded in the remote
migration history. Supabase’s environment guide recommends this staging-to-production promotion
model ([Managing environments](https://supabase.com/docs/guides/deployment/managing-environments)).

---

## 13. Phase 12 implementation order

The master Phase 12 is the sync/auth/Supabase phase (`docs/plan/00-PHASES.md:175-183`). Implement
its internal work in this order.

### Phase 12A — Local sync seam

Files:

```text
types/sync.ts
services/sync-queue.ts
scripts/test-sync.ts
supabase/config.toml
supabase/migrations/
supabase/seed.sql
```

Done when:

- Offline operations survive an app restart.
- Queue ordering is deterministic.
- Duplicate delivery is harmless.
- Dead-letter operations are inspectable.
- Local Docker rebuilds from zero.
- Pure tests pass.

### Phase 12B — Auth and profile

Files:

```text
app.json
services/supabase.ts
services/auth.ts
app/settings.tsx or the eventual account surface
```

Native dependencies and config plugins must be verified against Expo SDK v57 documentation before
writing code, per `AGENTS.md`. This phase includes profile upsert, session persistence, account
switching, deletion, and the runtime-version decision described in
`docs/plan/04-backend-shipping.md:1955-1970`.

Done when:

- The app remains usable signed out.
- Apple sign-in works on a real device against staging.
- The profile name is saved on first authorization.
- A cold start restores the session.
- Account deletion is real and complete.

### Phase 12C — Hosted schema and real sync

Files:

```text
supabase/migrations/*.sql
services/sync-queue.ts
services/sync-merge.ts
```

Done when:

- Two offline devices converge on the union of progress and history.
- No session, completion, discovery, or activity day disappears.
- Partial verse coverage survives merging.
- First-login local/remote merge preserves both sides.
- A different-account device stops rather than silently mixing data.
- RLS prevents cross-user reads and writes.
- Staging passes before production is linked.

### Phase 12D — Decide word mastery

Before calling Phase 12 complete, explicitly choose:

```text
WORD_MASTERY_SYNC_MODE_TBD = event-log | local-only
```

Do not ship an aggregate merge that cannot be proven correct.

---

## 14. Final design rules

1. **No `user_metrics` table.** Metrics are projections.
2. **No persisted overall score.** Recompute from raw measures.
3. **No integer streak authority.** Sync activity-day membership.
4. **No repeat counter authority.** Count completion events.
5. **No lossy Bible progress.** Preserve the verse bitmap or use an append-only verse event model.
6. **No silent account merge.** Ownership mismatch requires a user choice.
7. **No service-role key in the app.** RLS protects client-accessible data.
8. **No Docker volume upload.** Promote migration files.
9. **No production Dashboard drift.** Every schema change becomes a reviewed migration.
10. **No cloud audio or transcript by default.** Minimize sensitive data.
11. **No badge earned flag as primary truth.** Earned-ness is derived.
12. **No word-mastery half-sync.** Choose event-log or local-only.
13. **No local-only success claim for hosted auth.** Test staging on a real device.
14. **No claim that cloud metrics are complete yet.** Local analytics are substantially complete;
    Phase 12 is the missing identity and synchronization layer.

The goal is not to move the app’s center of gravity from MMKV to Supabase. The goal is to let a
person read scripture uninterrupted, then safely carry the raw history, earned progress, and chosen
settings to another device when they ask for that capability.
