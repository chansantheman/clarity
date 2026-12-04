import Constants from 'expo-constants';
import * as Haptics from 'expo-haptics';
import { ClearOfSides } from '@/components/clear-of-sides';
import { router, Stack } from 'expo-router';
import {
  ArrowRight,
  Check,
  Globe,
  Highlighter,
  Languages,
  Medal,
  Minus,
  Plus,
  Target,
  Trash2,
  Type,
  type LucideIcon,
} from 'lucide-react-native';
import {
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  useColorScheme,
  View,
} from 'react-native';

import { AnimatedRoundedNumber } from '@/components/animated-rounded-number';
import { PressableScale } from '@/components/pressable-scale';
import { SegmentedControl } from '@/components/segmented-control';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { metricColors } from '@/constants/metrics';
import { sessionColors, TELEPROMPTER_TEXT_SIZES } from '@/constants/session-theme';
import { useAppSettings, useInstalledTranslations, useSettingsUpdate } from '@/hooks/use-app-settings';
import { GOAL_OPTIONS } from '@/constants/goals';
import { useSetting } from '@/hooks/use-settings';
import { useMarkInteractive } from '@/hooks/use-mark-interactive';
import { TRANSLATIONS, type TranslationCode } from '@/lib/bible/canon';
import { GOAL_RANGE, GOAL_UNITS, type GoalUnit } from '@/lib/settings';
import { kv } from '@/services/kv';
import { deleteTranslation } from '@/services/translation-download';

const TEXT_SIZE_LABELS = ['Small', 'Medium', 'Large'] as const;
const BUNDLED_TRANSLATION_ORDER: readonly TranslationCode[] = ['KJV', 'BSB'];

/** Flat card surface, matching `app/passage-editor.tsx`: this app reserves glass
 * for chrome and CTAs, and a settings list is neither. It also sidesteps the
 * nested-glass rule outright — a card full of controls would otherwise need
 * every switch and stepper to avoid becoming a glass child. */
function Card({ children }: { children: React.ReactNode }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return <View style={[styles.card, { backgroundColor: palette[scheme].card }]}>{children}</View>;
}

function SectionTitle({ children }: { children: string }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return (
    <Text style={[styles.sectionTitle, { color: metricColors[scheme].label }]}>{children}</Text>
  );
}

type RowProps = {
  icon?: LucideIcon;
  title: string;
  caption?: string;
  /** Rendered at the trailing edge — a value, a check, a switch. */
  trailing?: React.ReactNode;
  onPress?: () => void;
  first?: boolean;
};

/** One settings row in the `RecordsCard` idiom: 40pt icon tile, 16 semibold
 * title, 13 regular caption, trailing slot. */
function Row({ icon: Icon, title, caption, trailing, onPress, first }: RowProps) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const theme = metricColors[scheme];

  const body = (
    <View style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: theme.divider }]}>
      {Icon ? (
        <View style={[styles.iconTile, { backgroundColor: theme.iconTile }]}>
          <Icon size={20} color={theme.ink} strokeWidth={1.8} />
        </View>
      ) : null}
      <View style={styles.rowCopy}>
        <Text style={[styles.rowTitle, { color: theme.ink }]}>{title}</Text>
        {caption ? (
          <Text style={[styles.rowCaption, { color: theme.caption }]}>{caption}</Text>
        ) : null}
      </View>
      {trailing}
    </View>
  );

  if (!onPress) return body;
  return (
    <PressableScale onPress={onPress} accessibilityRole="button">
      {body}
    </PressableScale>
  );
}

/** −/+ stepper around the goal value. 44pt targets, which is the floor. */
function Stepper({
  value,
  unit,
  onChange,
}: {
  value: number;
  unit: GoalUnit;
  onChange: (next: number) => void;
}) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = palette[scheme];
  const session = sessionColors[scheme];
  const theme = metricColors[scheme];
  const range = GOAL_RANGE[unit];

  const step = (direction: 1 | -1) => {
    const next = value + direction * range.step;
    if (next < range.min || next > range.max) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    Haptics.selectionAsync();
    onChange(next);
  };

  return (
    <View style={styles.stepper}>
      <PressableScale
        onPress={() => step(-1)}
        accessibilityRole="button"
        accessibilityLabel={`Decrease goal by ${range.step}`}
        hitSlop={8}
        style={[styles.stepButton, { backgroundColor: session.circleButton }]}>
        <Minus size={22} color={colors.foreground} strokeWidth={1.8} />
      </PressableScale>
      <View style={styles.stepValue}>
        <AnimatedRoundedNumber
          text={String(value)}
          value={value}
          color={colors.foreground}
          fontSize={38}
          font={fonts.bold}
          weight="bold"
          duration={0.6}
        />
        <Text style={[styles.stepUnit, { color: theme.unit }]}>
          {unit === 'minutes' ? 'minutes a day' : value === 1 ? 'chapter a day' : 'chapters a day'}
        </Text>
      </View>
      <PressableScale
        onPress={() => step(1)}
        accessibilityRole="button"
        accessibilityLabel={`Increase goal by ${range.step}`}
        hitSlop={8}
        style={[styles.stepButton, { backgroundColor: session.circleButton }]}>
        <Plus size={22} color={colors.foreground} strokeWidth={1.8} />
      </PressableScale>
    </View>
  );
}

/**
 * Preferences. Presented as a modal from the avatar capsule in `HeaderActions`,
 * which existed as an interactive glass button with no action before this.
 *
 * Everything here changes something observable. There is deliberately no
 * "Keep screen awake" row: `expo-keep-awake` is not a dependency of this
 * project, and a switch that flips nothing is worse than an absent one.
 */
export default function BibleSettingsScreen() {
  useMarkInteractive();

  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = palette[scheme];
  const theme = metricColors[scheme];
  const session = sessionColors[scheme];

  const settings = useAppSettings();
  // The minutes target is the one chosen in onboarding and Settings; only the
  // chapter target and the unit switch live in the Bible preferences.
  const [goalMinutes, setGoalMinutes] = useSetting('goalMinutes');
  const update = useSettingsUpdate();
  const installedTranslations = useInstalledTranslations();

  const unitIndex = GOAL_UNITS.indexOf(settings.goalUnit);

  const close = () => {
    Haptics.selectionAsync();
    router.back();
  };

  const version = Constants.expoConfig?.version ?? 'unknown';

  return (
    <>
      <ClearOfSides style={{ backgroundColor: colors.background }}>
        <ScrollView
          style={{ flex: 1 }}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}>
        <SectionTitle>DAILY GOAL</SectionTitle>
        <Card>
          <View style={styles.goalBody}>
            <SegmentedControl
              segments={['Minutes', 'Chapters']}
              selectedIndex={unitIndex === -1 ? 0 : unitIndex}
              onChange={(index) => {
                Haptics.selectionAsync();
                update({ goalUnit: GOAL_UNITS[index] });
              }}
            />
            {settings.goalUnit === 'minutes' ? (
              <SegmentedControl
                segments={GOAL_OPTIONS.map((option) => `${option.minutes} min`)}
                selectedIndex={Math.max(0, GOAL_OPTIONS.findIndex((o) => o.minutes === goalMinutes))}
                onChange={(index) => {
                  Haptics.selectionAsync();
                  setGoalMinutes(GOAL_OPTIONS[index].minutes);
                }}
              />
            ) : (
              <Stepper
                value={settings.dailyGoalChapters}
                unit="chapters"
                onChange={(next) => update({ dailyGoalChapters: next })}
              />
            )}
            <Text style={[styles.footnote, { color: theme.caption }]}>
              {settings.goalUnit === 'minutes'
                ? 'Counts every minute you spend speaking, in any mode.'
                : 'Counts chapters you read all the way through, out loud.'}
            </Text>
          </View>
        </Card>

        <SectionTitle>READING</SectionTitle>
        <Card>
          <Row
            first
            icon={Type}
            title="Text size"
            caption="What a chapter opens at. The Aa button still changes it mid-session."
          />
          <View style={styles.inlineControl}>
            <SegmentedControl
              segments={TEXT_SIZE_LABELS.slice(0, TELEPROMPTER_TEXT_SIZES.length)}
              selectedIndex={settings.teleprompterSizeIndex}
              onChange={(index) => {
                Haptics.selectionAsync();
                update({ teleprompterSizeIndex: index });
              }}
            />
          </View>
          <Row
            icon={Highlighter}
            title="Mark rare words"
            caption="Ink Rare and Singular finds in the text once you've said them. Off keeps the reading page exactly as it is."
            trailing={
              <Switch
                value={settings.markLexiconWords}
                onValueChange={(value) => {
                  Haptics.selectionAsync();
                  update({ markLexiconWords: value });
                }}
                trackColor={{ true: session.accent, false: undefined }}
              />
            }
          />
          <Row
            icon={ArrowRight}
            title="Auto-continue"
            caption={`Roll into the next chapter ${settings.autoContinue ? 'after 3 seconds' : 'only when you tap'}.`}
            trailing={
              <Switch
                value={settings.autoContinue}
                onValueChange={(value) => {
                  Haptics.selectionAsync();
                  update({ autoContinue: value });
                }}
                trackColor={{ true: session.accent, false: undefined }}
              />
            }
          />
        </Card>

        <SectionTitle>TRANSLATION</SectionTitle>
        <Card>
          {BUNDLED_TRANSLATION_ORDER.map((code, index) => {
            const translation = TRANSLATIONS[code];
            const active = settings.translation === code;
            return (
              <Row
                key={code}
                first={index === 0}
                icon={Languages}
                title={translation.title}
                caption={code}
                onPress={() => {
                  if (active) return;
                  Haptics.selectionAsync();
                  update({ translation: code });
                }}
                trailing={
                  active ? <Check size={20} color={theme.positive} strokeWidth={2.5} /> : null
                }
              />
            );
          })}
          {installedTranslations.map((translation) => {
            const active = settings.translation === translation.code;
            return (
              <Row
                key={translation.code}
                icon={Languages}
                title={translation.title}
                caption={
                  translation.year
                    ? `${translation.code} · ${translation.year} · ${translation.languageName}`
                    : `${translation.code} · ${translation.languageName}`
                }
                onPress={() => {
                  if (active) return;
                  Haptics.selectionAsync();
                  update({ translation: translation.code });
                }}
                trailing={
                  <View style={styles.translationRowTrailing}>
                    {active ? <Check size={20} color={theme.positive} strokeWidth={2.5} /> : null}
                    <PressableScale
                      onPress={() => {
                        Haptics.selectionAsync();
                        if (active) update({ translation: 'KJV' });
                        deleteTranslation(translation.code, kv);
                      }}
                      style={styles.translationDeleteButton}
                    >
                      <Trash2 size={18} color={theme.caption} strokeWidth={2} />
                    </PressableScale>
                  </View>
                }
              />
            );
          })}
          <Row
            icon={Globe}
            title="Add a translation"
            caption="Browse translations from other languages"
            onPress={() => {
              Haptics.selectionAsync();
              router.push('/translation-picker');
            }}
            trailing={<ArrowRight size={18} color={theme.caption} strokeWidth={2} />}
          />
        </Card>
        {/* Progress is stored per translation (`bc/<CODE>/…`), so switching
            shows that translation's coverage — nothing is deleted either way. */}
        <Text style={[styles.footnote, styles.looseFootnote, { color: theme.caption }]}>
          Each translation keeps its own progress. Switching back brings yours with it.
        </Text>

        <SectionTitle>BADGES</SectionTitle>
        <Card>
          <Row
            first
            icon={Medal}
            title="Preview all badges"
            caption="Shows every badge as earned in the grid, so you can look at the art. Doesn't touch your real progress or ceremonies."
            trailing={
              <Switch
                value={settings.previewAllBadges}
                onValueChange={(value) => {
                  Haptics.selectionAsync();
                  update({ previewAllBadges: value });
                }}
                trackColor={{ true: session.accent, false: undefined }}
              />
            }
          />
        </Card>

        <SectionTitle>ABOUT</SectionTitle>
        <Card>
          <Row first icon={Target} title="Version" trailing={<Value>{version}</Value>} />
          <Row
            title="Scripture text"
            caption="Bundled on device. Nothing you read is sent anywhere."
          />
        </Card>
        </ScrollView>
      </ClearOfSides>

      <Stack.Toolbar placement="left">
        <Stack.Toolbar.View hidesSharedBackground>
          <View style={styles.headerTitleBox}>
            <Text style={[styles.headerTitle, { color: colors.foreground }]}>Bible reading</Text>
          </View>
        </Stack.Toolbar.View>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="xmark" onPress={close} />
      </Stack.Toolbar>
    </>
  );
}

function Value({ children }: { children: string }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return <Text style={[styles.value, { color: metricColors[scheme].unit }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingBottom: 60, paddingTop: 8 },
  sectionTitle: {
    fontSize: 12,
    ...fonts.bold,
    letterSpacing: 1,
    marginTop: 28,
    marginBottom: 10,
    marginLeft: 4,
  },
  card: { borderRadius: 26, borderCurve: 'continuous', overflow: 'hidden' },
  translationRowTrailing: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  translationDeleteButton: { padding: 4 },
  goalBody: { padding: 16, gap: 16 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: { alignItems: 'center', gap: 2 },
  stepUnit: { fontSize: 13, ...fonts.medium },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 },
  iconTile: {
    width: 40,
    height: 40,
    borderRadius: 13,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 16, ...fonts.semibold, letterSpacing: -0.2 },
  rowCaption: { fontSize: 13, ...fonts.regular },
  inlineControl: { paddingHorizontal: 16, paddingBottom: 16, marginTop: -4 },
  value: { fontSize: 15, ...fonts.medium },
  footnote: { fontSize: 13, ...fonts.regular, lineHeight: 18 },
  looseFootnote: { marginTop: 10, marginHorizontal: 4 },
  headerTitleBox: { height: 44, justifyContent: 'center' },
  headerTitle: { fontSize: 20, ...fonts.bold, letterSpacing: -0.3 },
});
