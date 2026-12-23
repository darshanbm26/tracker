import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../hooks/useTheme';
import { minTouchTarget, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { CategoryIcon } from './CategoryIcon';

type PickerCategory = {
  id: string;
  name: string;
  color: string;
  icon: string;
};

type CategoryPickerProps = {
  // Already filtered and ordered by the caller.
  categories: readonly PickerCategory[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  // Shown when there is nothing to choose from.
  emptyMessage: string;
  onManage: () => void;
};

// Section 9: category chips for the Add form, one tap to choose.
export function CategoryPicker({
  categories,
  selectedId,
  onSelect,
  emptyMessage,
  onManage,
}: CategoryPickerProps) {
  const { colors } = useTheme();

  if (categories.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={[styles.text, { color: colors.textMuted }]}>
          {emptyMessage}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Manage categories"
          onPress={onManage}
          style={({ pressed }) => [
            styles.manage,
            {
              borderColor: colors.border,
              backgroundColor: colors.surface,
              opacity: pressed ? 0.7 : 1,
            },
          ]}
        >
          <Text style={[styles.manageLabel, { color: colors.text }]}>
            Manage categories
          </Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View accessibilityRole="radiogroup" style={styles.chips}>
      {categories.map((category) => {
        const selected = category.id === selectedId;
        return (
          <Pressable
            key={category.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={category.name}
            onPress={() => onSelect(category.id)}
            style={({ pressed }) => [
              styles.chip,
              {
                borderColor: selected ? colors.accent : colors.border,
                borderWidth: selected ? 2 : StyleSheet.hairlineWidth,
                backgroundColor: colors.surface,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <CategoryIcon
              icon={category.icon}
              color={category.color}
              size={28}
            />
            <Text style={[styles.text, { color: colors.text }]}>
              {category.name}
            </Text>
            {selected ? (
              <Ionicons name="checkmark" size={18} color={colors.accent} />
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget,
    borderRadius: minTouchTarget / 2,
    paddingLeft: spacing.sm,
    paddingRight: spacing.md,
    paddingVertical: spacing.xs,
  },
  text: {
    ...typography.body,
  },
  empty: {
    gap: spacing.sm,
    alignItems: 'flex-start',
  },
  manage: {
    minHeight: minTouchTarget,
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  manageLabel: {
    ...typography.button,
  },
});
