import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CategoryRow } from '../../src/components/CategoryRow';
import {
  useCategories,
  type CategorySectionType,
  type MoveDirection,
} from '../../src/hooks/useCategories';
import { useTheme } from '../../src/hooks/useTheme';
import { minTouchTarget, spacing } from '../../src/theme/spacing';
import { typography } from '../../src/theme/typography';

const SECTION_TITLES: Record<CategorySectionType, string> = {
  credit: 'Credit',
  debit: 'Debit',
};

export default function CategoriesScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { status, error, sections, reload, move } = useCategories();
  const [notice, setNotice] = useState<string | null>(null);
  // Ignores further taps once a navigation has started; released when this
  // screen is focused again.
  const navigating = useRef(false);

  useFocusEffect(
    useCallback(() => {
      navigating.current = false;
      setNotice(null);
    }, []),
  );

  const open = (href: string) => {
    if (navigating.current) {
      return;
    }
    navigating.current = true;
    router.push(href);
  };

  const onMove = (
    id: string,
    section: CategorySectionType,
    direction: MoveDirection,
  ) => {
    const result = move(id, section, direction);
    if (result.ok) {
      setNotice(null);
    } else if (result.error === 'stale') {
      setNotice('The list had changed, so it was refreshed. Try again.');
    } else if (result.error !== 'busy') {
      setNotice('The category couldn’t be moved. Nothing was changed.');
    }
  };

  const header = (
    <Stack.Screen
      options={{
        title: 'Categories',
        headerRight: () => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New category"
            onPress={() => open('/categories/new?type=debit')}
            style={({ pressed }) => [
              styles.headerButton,
              { opacity: pressed ? 0.6 : 1 },
            ]}
          >
            <Ionicons name="add" size={26} color={colors.accent} />
          </Pressable>
        ),
      }}
    />
  );

  if (status !== 'ready') {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        {header}
        {status === 'loading' ? (
          <ActivityIndicator
            color={colors.accent}
            accessibilityLabel="Loading"
          />
        ) : (
          <>
            <Text
              style={[styles.message, { color: colors.text }]}
              accessibilityLiveRegion="polite"
            >
              {error === 'refresh_after_change'
                ? 'Your change was saved, but the list couldn’t be refreshed.'
                : 'Categories couldn’t be loaded.'}
            </Text>
            <TextButton label="Try again" onPress={reload} />
          </>
        )}
      </View>
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={{
        paddingBottom: insets.bottom + spacing.lg,
      }}
    >
      {header}
      {notice !== null ? (
        <View
          style={[styles.notice, { borderColor: colors.border }]}
          accessibilityLiveRegion="polite"
        >
          <Ionicons
            name="information-circle-outline"
            size={20}
            color={colors.text}
          />
          <Text style={[styles.noticeText, { color: colors.text }]}>
            {notice}
          </Text>
        </View>
      ) : null}
      {sections.map((section) => {
        const title = SECTION_TITLES[section.type];
        const newHref = `/categories/new?type=${section.type}`;
        return (
          <View key={section.type} style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text
                accessibilityRole="header"
                style={[styles.sectionTitle, { color: colors.textMuted }]}
              >
                {title}
              </Text>
              <TextButton
                label={`Add ${title.toLowerCase()}`}
                accessibilityLabel={`Add ${title.toLowerCase()} category`}
                onPress={() => open(newHref)}
              />
            </View>
            <View
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              {section.active.length === 0 ? (
                <Text style={[styles.empty, { color: colors.textMuted }]}>
                  {section.archived.length === 0
                    ? `No ${title.toLowerCase()} categories yet.`
                    : `No active ${title.toLowerCase()} categories.`}
                </Text>
              ) : null}
              {section.active.map((category, index) => (
                <CategoryRow
                  key={`${section.type}:${category.id}`}
                  name={category.name}
                  icon={category.icon}
                  color={category.color}
                  isBoth={category.type === 'both'}
                  isArchived={false}
                  onPress={() => open(`/categories/${category.id}`)}
                  onMoveUp={() => onMove(category.id, section.type, 'up')}
                  onMoveDown={() => onMove(category.id, section.type, 'down')}
                  canMoveUp={index > 0}
                  canMoveDown={index < section.active.length - 1}
                />
              ))}
              {section.archived.length > 0 ? (
                <Text
                  accessibilityRole="header"
                  style={[styles.archivedTitle, { color: colors.textMuted }]}
                >
                  Archived
                </Text>
              ) : null}
              {section.archived.map((category) => (
                <CategoryRow
                  key={`${section.type}:${category.id}`}
                  name={category.name}
                  icon={category.icon}
                  color={category.color}
                  isBoth={category.type === 'both'}
                  isArchived
                  onPress={() => open(`/categories/${category.id}`)}
                />
              ))}
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}

type TextButtonProps = {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
};

function TextButton({ label, accessibilityLabel, onPress }: TextButtonProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.textButton,
        { opacity: pressed ? 0.6 : 1 },
      ]}
    >
      <Text style={[styles.textButtonLabel, { color: colors.accent }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.lg,
  },
  message: {
    ...typography.body,
    textAlign: 'center',
  },
  headerButton: {
    minWidth: minTouchTarget,
    minHeight: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
  },
  noticeText: {
    ...typography.body,
    flex: 1,
  },
  section: {
    marginTop: spacing.lg,
    paddingHorizontal: spacing.md,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  sectionTitle: {
    ...typography.button,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    overflow: 'hidden',
  },
  empty: {
    ...typography.body,
    padding: spacing.md,
  },
  archivedTitle: {
    ...typography.body,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  textButton: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textButtonLabel: {
    ...typography.button,
  },
});
