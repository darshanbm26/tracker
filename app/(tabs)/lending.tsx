// Lending (docs/ARCHITECTURE.md, Sections 7.4 and 9; owner decisions T5.1
// D2, D10, D12): the current outstanding totals, then everyone with their
// own balance: people with a balance first, then settled people and people
// with no entries yet. Tap a person for their ledger. No floating button:
// Add person is in the header (and in the empty state).

import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { CycleButton } from '../../src/components/CyclePreview';
import { PersonRow } from '../../src/components/PersonRow';
import { useLending } from '../../src/hooks/useLending';
import { useTheme } from '../../src/hooks/useTheme';
import type { PersonSummary } from '../../src/lib/people';
import { formatPaise } from '../../src/lib/money';
import { minTouchTarget, spacing } from '../../src/theme/spacing';
import { typography } from '../../src/theme/typography';

const addPerson = () => router.push('/people/new');

export default function LendingScreen() {
  const { colors } = useTheme();
  const lending = useLending();

  const header = (
    <Tabs.Screen
      options={{
        headerRight: () => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add person"
            onPress={addPerson}
            style={({ pressed }) => [
              styles.headerButton,
              { opacity: pressed ? 0.6 : 1 },
            ]}
          >
            <Ionicons
              name="person-add-outline"
              size={22}
              color={colors.accent}
            />
            <Text style={[styles.headerLabel, { color: colors.accent }]}>
              Add person
            </Text>
          </Pressable>
        ),
      }}
    />
  );

  const { view } = lending;
  if (lending.status !== 'ready' || view === null) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        {header}
        {lending.status === 'loading' ? (
          <ActivityIndicator
            color={colors.accent}
            accessibilityLabel="Loading"
          />
        ) : (
          <>
            <Text style={[styles.message, { color: colors.text }]}>
              Lending couldn’t be loaded.
            </Text>
            <CycleButton label="Try again" onPress={lending.reload} />
          </>
        )}
      </View>
    );
  }

  const { outstanding, settled, totals } = view;
  if (outstanding.length === 0 && settled.length === 0) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        {header}
        <Text style={[styles.message, { color: colors.textMuted }]}>
          No people yet. Add someone you lend to or borrow from.
        </Text>
        <CycleButton label="Add person" primary onPress={addPerson} />
      </View>
    );
  }

  const owedToYou = formatPaise(totals.lentOutPaise);
  const youOwe = formatPaise(totals.borrowedPaise);

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      {header}
      {lending.refreshFailed ? (
        <Text style={[styles.note, { color: colors.textMuted }]}>
          Lending couldn’t be refreshed. Showing the last loaded data.
        </Text>
      ) : null}

      <View
        accessible
        accessibilityLabel={`Current outstanding. Owed to you ${owedToYou}. You owe ${youOwe}.`}
        style={[
          styles.card,
          styles.totals,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.small, { color: colors.textMuted }]}>
          Current outstanding
        </Text>
        {/* As on Home: content-width columns that wrap instead of letting an
            amount break. */}
        <View style={styles.columns}>
          <View style={styles.figure}>
            <Text style={[styles.small, { color: colors.textMuted }]}>
              Owed to you
            </Text>
            <Text
              style={[
                styles.total,
                {
                  color: totals.lentOutPaise > 0 ? colors.credit : colors.text,
                },
              ]}
            >
              {owedToYou}
            </Text>
          </View>
          <View style={styles.figure}>
            <Text style={[styles.small, { color: colors.textMuted }]}>
              You owe
            </Text>
            <Text
              style={[
                styles.total,
                {
                  color: totals.borrowedPaise > 0 ? colors.debit : colors.text,
                },
              ]}
            >
              {youOwe}
            </Text>
          </View>
        </View>
        <Text style={[styles.small, { color: colors.textMuted }]}>
          Each person is counted separately. Not counted as credits or debits.
        </Text>
      </View>

      <PeopleSection title="Outstanding" rows={outstanding} />
      <PeopleSection title="Settled" rows={settled} />
    </ScrollView>
  );
}

function PeopleSection({
  title,
  rows,
}: {
  title: string;
  rows: readonly PersonSummary[];
}) {
  const { colors } = useTheme();
  if (rows.length === 0) {
    return null;
  }
  return (
    <View style={styles.section}>
      <Text
        accessibilityRole="header"
        style={[styles.heading, { color: colors.text }]}
      >
        {title}
      </Text>
      <View
        style={[
          styles.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        {rows.map((row, index) => (
          <View
            key={row.person.id}
            style={
              index === 0
                ? null
                : {
                    borderTopColor: colors.border,
                    borderTopWidth: StyleSheet.hairlineWidth,
                  }
            }
          >
            <PersonRow
              summary={row}
              onPress={() => router.push(`/people/${row.person.id}`)}
            />
          </View>
        ))}
      </View>
    </View>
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
  content: {
    gap: spacing.md,
    padding: spacing.md,
  },
  note: {
    ...typography.body,
  },
  headerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing.md,
  },
  headerLabel: {
    ...typography.button,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    overflow: 'hidden',
  },
  totals: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  columns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: spacing.lg,
    rowGap: spacing.sm,
  },
  figure: {
    flexGrow: 1,
    flexShrink: 0,
    gap: 2,
  },
  small: {
    ...typography.body,
    fontSize: 14,
  },
  total: {
    ...typography.button,
    fontSize: 20,
  },
  section: {
    gap: spacing.sm,
  },
  heading: {
    ...typography.button,
  },
});
