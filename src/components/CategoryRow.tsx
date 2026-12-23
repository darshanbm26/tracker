import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../hooks/useTheme';
import { minTouchTarget, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { CategoryIcon } from './CategoryIcon';

type CategoryRowProps = {
  name: string;
  icon: string;
  color: string;
  isBoth: boolean;
  isArchived: boolean;
  onPress: () => void;
  // Move controls are shown only when both handlers are given.
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
};

// One category in the Categories list: icon, name, text tags for "Both" and
// "Archived" (so the state never depends on colour alone), and optional
// move-up / move-down buttons.
export function CategoryRow({
  name,
  icon,
  color,
  isBoth,
  isArchived,
  onPress,
  onMoveUp,
  onMoveDown,
  canMoveUp = false,
  canMoveDown = false,
}: CategoryRowProps) {
  const { colors } = useTheme();
  const tags = [isBoth ? 'Both' : null, isArchived ? 'Archived' : null].filter(
    (tag): tag is string => tag !== null,
  );
  const showMove = onMoveUp !== undefined && onMoveDown !== undefined;

  return (
    <View style={[styles.row, { borderBottomColor: colors.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[name, ...tags].join(', ')}
        accessibilityHint="Opens the category to edit it"
        onPress={onPress}
        style={({ pressed }) => [styles.main, { opacity: pressed ? 0.7 : 1 }]}
      >
        <CategoryIcon icon={icon} color={color} muted={isArchived} />
        <View style={styles.text}>
          <Text
            style={[
              styles.name,
              { color: isArchived ? colors.textMuted : colors.text },
            ]}
          >
            {name}
          </Text>
          {tags.length > 0 ? (
            <Text style={[styles.tags, { color: colors.textMuted }]}>
              {tags.join(' · ')}
            </Text>
          ) : null}
        </View>
        {showMove ? null : (
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        )}
      </Pressable>
      {showMove ? (
        <>
          <MoveButton
            label={`Move ${name} up`}
            icon="arrow-up"
            enabled={canMoveUp}
            onPress={onMoveUp}
          />
          <MoveButton
            label={`Move ${name} down`}
            icon="arrow-down"
            enabled={canMoveDown}
            onPress={onMoveDown}
          />
        </>
      ) : null}
    </View>
  );
}

type MoveButtonProps = {
  label: string;
  icon: 'arrow-up' | 'arrow-down';
  enabled: boolean;
  onPress: () => void;
};

function MoveButton({ label, icon, enabled, onPress }: MoveButtonProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.moveButton,
        { opacity: !enabled ? 0.3 : pressed ? 0.6 : 1 },
      ]}
    >
      <Ionicons name={icon} size={20} color={colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  main: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: minTouchTarget + spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  text: {
    flex: 1,
  },
  name: {
    ...typography.body,
  },
  tags: {
    ...typography.body,
  },
  moveButton: {
    width: minTouchTarget,
    height: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
