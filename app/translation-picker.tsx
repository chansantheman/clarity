import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, Download, Globe } from 'lucide-react-native';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';

import { ClearOfSides } from '@/components/clear-of-sides';
import { EmptyStateCard } from '@/components/empty-state-card';
import { PressableScale } from '@/components/pressable-scale';
import { SectionHeader } from '@/components/practice/section-header';
import { palette } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import { metricColors } from '@/constants/metrics';
import { useInstalledTranslations, useSettingsUpdate } from '@/hooks/use-app-settings';
import { kv } from '@/services/kv';
import {
  groupByLanguage,
  hasValidCachedCatalog,
  listAvailableTranslations,
  refreshCatalog,
  type CatalogEntry,
} from '@/services/translation-catalog';
import { downloadTranslation, type DownloadProgress } from '@/services/translation-download';

/** Browse and download translations from the PrayerPulse catalog. BSB/KJV
 * never appear here — they're filtered out at the catalog layer since they're
 * already bundled. Downloading writes the translation's JSON permanently to
 * disk and builds a derived SQLite index; nothing here calls the network
 * again once a translation is installed. */
export default function TranslationPickerScreen() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = palette[scheme];
  const theme = metricColors[scheme];
  const update = useSettingsUpdate();
  const installed = useInstalledTranslations();
  const installedCodes = useMemo(() => new Set(installed.map((t) => t.code)), [installed]);

  const [entries, setEntries] = useState<CatalogEntry[]>(() => listAvailableTranslations());
  const [selectedLanguage, setSelectedLanguage] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [downloadingCode, setDownloadingCode] = useState<string | null>(null);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const fresh = await refreshCatalog();
      setEntries(fresh);
    } catch {
      setError('Could not reach the translation catalog. Check your connection and try again.');
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!hasValidCachedCatalog()) void refresh();
  }, [refresh]);

  const groups = useMemo(() => groupByLanguage(entries), [entries]);
  const languages = useMemo(() => groups.map((g) => ({ language: g.language, name: g.languageName })), [groups]);
  const visibleGroups = selectedLanguage ? groups.filter((g) => g.language === selectedLanguage) : groups;

  const handleDownload = useCallback(
    async (entry: CatalogEntry) => {
      Haptics.selectionAsync();
      setDownloadingCode(entry.code);
      setProgress(null);
      setError(null);
      try {
        await downloadTranslation(entry, kv, setProgress);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        update({ translation: entry.code });
      } catch {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setError(`Couldn't download ${entry.title}. Try again in a moment.`);
      } finally {
        setDownloadingCode(null);
        setProgress(null);
      }
    },
    [update],
  );

  return (
    <>
      <Stack.Screen
        options={{
          headerLeft: () => (
            <PressableScale
              onPress={() => router.back()}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Back">
              <ChevronLeft size={26} color={theme.ink} strokeWidth={2} />
            </PressableScale>
          ),
        }}
      />
      <ClearOfSides style={{ backgroundColor: colors.background }}>
        <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={theme.caption} />
      }
      showsVerticalScrollIndicator={false}>
      {entries.length === 0 && !refreshing ? (
        <EmptyStateCard
          icon={Globe}
          title="No translations loaded yet"
          subtitle={
            error ?? 'Pull down to fetch the current list of translations from the catalog.'
          }
        />
      ) : (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}>
            <LanguageChip
              label="All languages"
              active={selectedLanguage == null}
              onPress={() => setSelectedLanguage(null)}
            />
            {languages.map((l) => (
              <LanguageChip
                key={l.language}
                label={l.name}
                active={selectedLanguage === l.language}
                onPress={() => setSelectedLanguage(l.language)}
              />
            ))}
          </ScrollView>

          {error ? (
            <Text style={[styles.errorText, { color: theme.caption }]}>{error}</Text>
          ) : null}

          {visibleGroups.map((group) => (
            <View key={group.language}>
              <SectionHeader title={group.languageName} />
              {group.entries.map((entry) => {
                const isInstalled = installedCodes.has(entry.code);
                const isDownloading = downloadingCode === entry.code;
                return (
                  <PressableScale
                    key={entry.code}
                    disabled={isInstalled || isDownloading}
                    onPress={() => handleDownload(entry)}
                    style={[styles.row, { borderBottomColor: theme.divider }]}>
                    <View style={styles.rowCopy}>
                      <Text style={[styles.rowTitle, { color: theme.ink }]} numberOfLines={1}>
                        {entry.title}
                      </Text>
                      <Text style={[styles.rowCaption, { color: theme.caption }]}>
                        {entry.year ? `${entry.code} · ${entry.year}` : entry.code}
                      </Text>
                    </View>
                    {isInstalled ? (
                      <Check size={20} color={theme.positive} strokeWidth={2.5} />
                    ) : isDownloading ? (
                      <View style={styles.downloadingState}>
                        <ActivityIndicator color={theme.caption} />
                        {progress && progress.totalBytes > 0 ? (
                          <Text style={[styles.progressText, { color: theme.caption }]}>
                            {Math.round((progress.bytesWritten / progress.totalBytes) * 100)}%
                          </Text>
                        ) : null}
                      </View>
                    ) : (
                      <Download size={20} color={theme.caption} strokeWidth={1.8} />
                    )}
                  </PressableScale>
                );
              })}
            </View>
          ))}
        </>
      )}
      </ScrollView>
      </ClearOfSides>
    </>
  );
}

function LanguageChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const theme = metricColors[scheme];
  const colors = palette[scheme];
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      style={[
        styles.chip,
        { backgroundColor: active ? theme.ink : theme.iconTile },
      ]}>
      <Text
        style={[styles.chipLabel, { color: active ? colors.background : theme.ink }]}
        numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 140 },
  chipRow: { gap: 8, paddingBottom: 8 },
  chip: {
    paddingHorizontal: 16,
    height: 36,
    borderRadius: 18,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipLabel: { fontSize: 14, fontFamily: fonts.semibold },
  errorText: { fontSize: 13, fontFamily: fonts.regular, marginTop: 12 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  rowCopy: { flex: 1 },
  rowTitle: { fontSize: 17, fontFamily: fonts.semibold, letterSpacing: -0.2 },
  rowCaption: { fontSize: 13, fontFamily: fonts.regular, marginTop: 2 },
  downloadingState: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  progressText: { fontSize: 13, fontFamily: fonts.regular },
});
