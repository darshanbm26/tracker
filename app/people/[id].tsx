// Person ledger (docs/ARCHITECTURE.md, Section 9; owner decisions T5.1
// D1, D6–D8): the current outstanding balance at the top, then every live
// entry for this person, newest first. Upcoming entries are listed but not
// counted until their time. Entries can't be edited or deleted in v1.

import { router, Stack, useLocalSearchParams } from 'expo-router';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { CycleButton } from '../../src/components/CyclePreview';
import { LendingEntryRow } from '../../src/components/LendingEntryRow';
import { usePersonLedger } from '../../src/hooks/usePersonLedger';
import { useTheme } from '../../src/hooks/useTheme';
import { balanceAmount, balanceHeadline, routeId } from '../../src/lib/people';
import { spacing } from '../../src/theme/spacing';
import { typography } from '../../src/theme/typography';

export default function PersonLedgerScreen() {
  const { colors } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const personId = routeId(id);
  const ledger = usePersonLedger(personId);
  const { view } = ledger;

  if (ledger.status !== 'ready' || view === null) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ title: 'Person' }} />
        {ledger.status === 'loading' ? (
          <ActivityIndicator
            color={colors.accent}
            accessibilityLabel="Loading"
          />
        ) : ledger.status === 'missing' ? (
          <>
            <Text style={[styles.message, { color: colors.text }]}>
              This person no longer exists.
            </Text>
            <CycleButton label="Back" onPress={() => router.back()} />
          </>
        ) : (
          <>
            <Text style={[styles.message, { color: colors.text }]}>
              This ledger couldn’t be loaded.
            </Text>
            <CycleButton label="Try again" onPress={ledger.reload} />
          </>
        )}
      </View>
    );
  }

  const { summary, entries, now } = view;
  const { person, balancePaise, upcomingCount } = summary;
  const headline = balanceHeadline(person.name, balancePaise);
  const amount = balanceAmount(balancePaise);
  const addEntry = () =>
    router.push({ pathname: '/people/entry', params: { personId: person.id } });

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      <Stack.Screen options={{ title: person.name }} />
      {ledger.refreshFailed ? (
        <Text style={[styles.body, { color: colors.textMuted }]}>
          The ledger couldn’t be refreshed. Showing the last loaded data.
        </Text>
      ) : null}

      <View
        accessible
        accessibilityLabel={
          balancePaise === 0
            ? `${headline}. Current outstanding balance zero.`
            : `${headline} ${amount}. Current outstanding balance.`
        }
        style={[
          styles.card,
          styles.balance,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.small, { color: colors.textMuted }]}>
          Current outstanding
        </Text>
        <Text style={[styles.headline, { color: colors.text }]}>
          {headline}
        </Text>
        <Text
          style={[
            styles.amount,
            {
              color:
                balancePaise > 0
                  ? colors.credit
                  : balancePaise < 0
                    ? colors.debit
                    : colors.text,
            },
          ]}
        >
          {amount}
        </Text>
        {upcomingCount > 0 ? (
          <Text style={[styles.small, { color: colors.textMuted }]}>
            {upcomingCount === 1
              ? '1 upcoming entry isn’t counted yet.'
              : `${upcomingCount} upcoming entries aren’t counted yet.`}
          </Text>
        ) : null}
        {person.note !== null ? (
          <Text style={[styles.small, { color: colors.textMuted }]}>
            {person.note}
          </Text>
        ) : null}
      </View>

      <CycleButton
        label="Add entry"
        primary
        accessibilityHint={`Adds a lending entry with ${person.name}`}
        onPress={addEntry}
      />

      <View style={styles.section}>
        <Text
          accessibilityRole="header"
          style={[styles.heading, { color: colors.text }]}
        >
          Entries
        </Text>
        {entries.length === 0 ? (
          <Text style={[styles.body, { color: colors.textMuted }]}>
            No entries yet.
          </Text>
        ) : (
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {entries.map((entry, index) => (
              <View
                key={entry.id}
                style={
                  index === 0
                    ? null
                    : {
                        borderTopColor: colors.border,
                        borderTopWidth: StyleSheet.hairlineWidth,
                      }
                }
              >
                <LendingEntryRow entry={entry} now={now} />
              </View>
            ))}
          </View>
        )}
      </View>
    </ScrollView>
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
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    overflow: 'hidden',
  },
  balance: {
    padding: spacing.md,
    gap: spacing.xs,
  },
  small: {
    ...typography.body,
    fontSize: 14,
  },
  headline: {
    ...typography.body,
  },
  amount: {
    ...typography.button,
    fontSize: 28,
  },
  body: {
    ...typography.body,
  },
  section: {
    gap: spacing.sm,
  },
  heading: {
    ...typography.button,
  },
});
