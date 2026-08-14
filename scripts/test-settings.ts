/**
 * Self-tests for `lib/settings.ts` — the preferences store.
 *
 * Pure JS — run with:
 *   bun scripts/test-settings.ts
 *
 * The two properties worth proving are the ones that cause real damage when
 * they break: a corrupt stored goal must never reach the ring (it divides), and
 * a write that doesn't verify must leave the previous value intact rather than
 * half-applying a patch.
 */

import { META_KEY } from '../lib/history-schema';
import { createMemoryKv, type KvBackend } from '../lib/history-store';
import {
  clampGoal,
  createSettingsStore,
  dailyGoal,
  DEFAULT_SETTINGS,
  formatGoal,
  GOAL_RANGE,
} from '../lib/settings';
import { todayProgress, weeklyHistory } from '../lib/stats';
import type { SessionRecord } from '../types/history';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string, detail?: unknown) {
  if (condition) {
    passed++;
  } else {
    failed++;
    console.error(`  FAIL: ${label}`, detail !== undefined ? JSON.stringify(detail) : '');
  }
}

function assertEq<T>(actual: T, expected: T, label: string) {
  assert(
    JSON.stringify(actual) === JSON.stringify(expected),
    `${label} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`,
  );
}

function section(name: string) {
  console.log(`\n== ${name}`);
}

// ---------------------------------------------------------------------------
section('clampGoal snaps and bounds');
{
  assertEq(clampGoal('minutes', 23), 25, 'minutes snap to the 5-minute step');
  assertEq(clampGoal('minutes', 1), GOAL_RANGE.minutes.min, 'below the floor clamps up');
  assertEq(clampGoal('minutes', 9_999), GOAL_RANGE.minutes.max, 'above the ceiling clamps down');
  assertEq(clampGoal('minutes', Number.NaN), GOAL_RANGE.minutes.fallback, 'NaN falls back');
  assertEq(clampGoal('chapters', 3.4), 3, 'chapters round to whole numbers');
  assertEq(clampGoal('chapters', 0), GOAL_RANGE.chapters.min, 'a zero chapter goal is impossible');
}

// ---------------------------------------------------------------------------
section('defaults when nothing is stored');
{
  const store = createSettingsStore({ kv: createMemoryKv() });
  assertEq(store.getAll(), DEFAULT_SETTINGS, 'an empty backend reads as the defaults');
  assert(store.getAll() === store.getAll(), 'the snapshot is reference-stable');
}

// ---------------------------------------------------------------------------
section('marking scripture is opt-in');
{
  const kv = createMemoryKv();
  const store = createSettingsStore({ kv });
  // The reading page is the one surface that must stay calm, so the default
  // has to be OFF — a fresh install must never ink scripture.
  assertEq(store.getAll().markLexiconWords, false, 'off until asked for');
  assertEq(DEFAULT_SETTINGS.markLexiconWords, false, 'and the default says so');

  store.update({ markLexiconWords: true });
  assertEq(store.getAll().markLexiconWords, true, 'turning it on sticks');
  assertEq(createSettingsStore({ kv }).getAll().markLexiconWords, true, 'and survives a restart');

  store.update({ markLexiconWords: false });
  assertEq(store.getAll().markLexiconWords, false, 'and it turns back off');
  assertEq(
    createSettingsStore({ kv: createMemoryKv({ [META_KEY.markLexiconWords]: 'yes' as never }) })
      .getAll().markLexiconWords,
    false,
    'a non-boolean on disk falls back to off rather than inking the page',
  );
}

// ---------------------------------------------------------------------------
section('reading is total');
{
  // Every one of these is a value a bad write, an older build, or a corrupt
  // page could leave behind. None of them may escape into the app.
  const kv = createMemoryKv({
    [META_KEY.goalUnit]: 'furlongs',
    [META_KEY.dailyGoalMinutes]: 0,
    [META_KEY.dailyGoalChapters]: 9_000,
    [META_KEY.bibleTranslation]: 'NIV',
    [META_KEY.teleprompterSize]: 47,
    [META_KEY.autoContinue]: true,
  });
  const settings = createSettingsStore({ kv }).getAll();
  assertEq(settings.goalUnit, 'minutes', 'an unknown unit falls back');
  assertEq(settings.dailyGoalMinutes, GOAL_RANGE.minutes.min, 'a zero goal clamps to the floor');
  assertEq(settings.dailyGoalChapters, GOAL_RANGE.chapters.max, 'an absurd goal clamps to the ceiling');
  assertEq(settings.translation, 'KJV', 'a translation outside the canon falls back');
  assertEq(settings.teleprompterSizeIndex, DEFAULT_SETTINGS.teleprompterSizeIndex, 'an out-of-range size falls back');
  assert(settings.dailyGoalMinutes > 0, 'the goal can never be zero — it is a denominator');
}

// ---------------------------------------------------------------------------
section('update persists, notifies, and normalizes');
{
  const kv = createMemoryKv();
  const store = createSettingsStore({ kv });
  let notifications = 0;
  store.subscribe(() => {
    notifications += 1;
  });

  const before = store.getAll();
  store.update({ goalUnit: 'chapters', dailyGoalChapters: 4 });
  assertEq(store.getAll().goalUnit, 'chapters', 'unit is applied');
  assertEq(store.getAll().dailyGoalChapters, 4, 'amount is applied');
  assertEq(notifications, 1, 'one notification per applied patch');
  assert(store.getAll() !== before, 'the snapshot identity changes on a real change');

  const after = store.getAll();
  store.update({ dailyGoalChapters: 4 });
  assertEq(notifications, 1, 'a no-op patch does not notify');
  assert(store.getAll() === after, 'a no-op patch keeps the same snapshot');

  store.update({ dailyGoalMinutes: 3 });
  assertEq(store.getAll().dailyGoalMinutes, GOAL_RANGE.minutes.min, 'writes are clamped too');
  assertEq(kv.getNumber(META_KEY.dailyGoalMinutes), GOAL_RANGE.minutes.min, 'the clamped value is what lands on disk');

  // A fresh store over the same backend must agree with the one that wrote it.
  assertEq(createSettingsStore({ kv }).getAll(), store.getAll(), 'rehydrates to the same settings');
}

// ---------------------------------------------------------------------------
section('a failed write leaves the previous value in place');
{
  const inner = createMemoryKv();
  let sabotage = false;
  // Silently drops the write, so the read-back disagrees with what was set —
  // the exact failure the write-then-verify rule exists to catch, and the one
  // a full disk actually produces.
  const kv: KvBackend = {
    ...inner,
    set: (key, value) => {
      if (sabotage && key === META_KEY.dailyGoalMinutes) return;
      inner.set(key, value);
    },
  };
  const store = createSettingsStore({ kv });
  store.update({ dailyGoalMinutes: 30 });
  assertEq(store.getAll().dailyGoalMinutes, 30, 'a healthy write lands');

  sabotage = true;
  const result = store.update({ dailyGoalMinutes: 45 });
  assertEq(result.dailyGoalMinutes, 30, 'the in-memory value is not advanced by an unverified write');
  assertEq(inner.getNumber(META_KEY.dailyGoalMinutes), 30, 'the prior value is restored on disk');
}

// ---------------------------------------------------------------------------
section('reset clears every preference');
{
  const kv = createMemoryKv();
  const store = createSettingsStore({ kv });
  store.update({ goalUnit: 'chapters', dailyGoalChapters: 7, translation: 'BSB', autoContinue: false });
  store.reset();
  assertEq(store.getAll(), DEFAULT_SETTINGS, 'reset returns the defaults');
  assertEq(kv.getAllKeys().length, 0, 'no preference keys survive a reset');
}

// ---------------------------------------------------------------------------
section('the goal drives the ring');
{
  const rec = (overrides: Partial<SessionRecord>): SessionRecord => ({
    v: 2,
    id: 'test',
    seq: 1,
    completedAt: Date.parse('2026-08-13T12:00:00Z'),
    tzOffsetMinutes: new Date(Date.parse('2026-08-13T12:00:00Z')).getTimezoneOffset(),
    mode: 'scripture',
    endedReason: 'completed',
    durationMs: 5 * 60_000,
    accuracy: 0,
    fluency: 0,
    completeness: 0,
    intonation: 0,
    paceWpm: 0,
    targetWpm: 130,
    fillerCount: 0,
    spokenWords: 100,
    source: 'live',
    wordCounts: { good: 0, mispronounced: 0, omitted: 0, inserted: 0 },
    challengingWords: [],
    ...overrides,
  });
  const now = Date.parse('2026-08-13T12:00:00Z');
  const today = [rec({}), rec({ id: 'b', seq: 2 })];

  assertEq(
    todayProgress(today, now, { unit: 'minutes', amount: 20 }),
    0.5,
    'ten minutes against a twenty-minute goal is half',
  );
  assertEq(
    todayProgress(today, now, { unit: 'chapters', amount: 4 }),
    0.5,
    'two chapters against a four-chapter goal is half',
  );
  assertEq(
    todayProgress([rec({ endedReason: 'abandoned' })], now, { unit: 'chapters', amount: 1 }),
    0,
    'an abandoned chapter counts no chapters',
  );
  assertEq(
    todayProgress([rec({ mode: 'passage' })], now, { unit: 'chapters', amount: 1 }),
    0,
    'a practice passage is not a chapter',
  );
  assert(
    todayProgress([rec({ mode: 'passage' })], now, { unit: 'minutes', amount: 20 }) > 0,
    'but a practice passage does count minutes',
  );
  assertEq(
    todayProgress(today, now, { unit: 'minutes', amount: 0 }),
    1,
    'a corrupt zero goal is floored at 1 rather than dividing by zero',
  );

  const yesterday = Date.parse('2026-08-12T12:00:00Z');
  const week = [
    rec({ completedAt: yesterday, tzOffsetMinutes: new Date(yesterday).getTimezoneOffset() }),
  ];
  const history = weeklyHistory(week, now, { unit: 'chapters', amount: 1 });
  assertEq(history.length, 5, 'five prior days');
  assertEq(history[4], true, 'yesterday met a one-chapter goal');
  assertEq(history[0], false, 'five days ago did not');
}

// ---------------------------------------------------------------------------
section('goal formatting');
{
  assertEq(formatGoal({ unit: 'minutes', amount: 20 }), '20 min', 'minutes');
  assertEq(formatGoal({ unit: 'chapters', amount: 1 }), '1 chapter', 'singular chapter');
  assertEq(formatGoal({ unit: 'chapters', amount: 3 }), '3 chapters', 'plural chapters');
  assertEq(
    dailyGoal({ ...DEFAULT_SETTINGS, goalUnit: 'chapters', dailyGoalChapters: 2 }),
    { unit: 'chapters', amount: 2 },
    'dailyGoal reads the selected unit',
  );
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
