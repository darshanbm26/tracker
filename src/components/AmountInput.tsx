import { StyleSheet, Text, TextInput, View } from 'react-native';

import { useTheme } from '../hooks/useTheme';
import { minTouchTarget, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

type AmountInputProps = {
  value: string;
  onChangeText: (text: string) => void;
  onBlur: () => void;
  // Shown by the screen below the field; used here for the accessible
  // state only.
  invalid: boolean;
};

// Section 9: the Add form's big amount input, in rupees, with the numeric
// keypad. It holds the text exactly as typed; parsing belongs to
// src/lib/money.ts.
export function AmountInput({
  value,
  onChangeText,
  onBlur,
  invalid,
}: AmountInputProps) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.box,
        {
          borderColor: invalid ? colors.text : colors.border,
          backgroundColor: colors.surface,
        },
      ]}
    >
      <Text
        style={[styles.currency, { color: colors.textMuted }]}
        accessible={false}
        importantForAccessibility="no"
      >
        ₹
      </Text>
      <TextInput
        accessibilityLabel="Amount in rupees"
        accessibilityHint={invalid ? 'The amount needs attention' : undefined}
        value={value}
        onChangeText={onChangeText}
        onBlur={onBlur}
        autoFocus
        keyboardType="decimal-pad"
        inputMode="decimal"
        autoCorrect={false}
        placeholder="0"
        placeholderTextColor={colors.textMuted}
        style={[styles.input, { color: colors.text }]}
      />
    </View>
  );
}

// Larger than body text so the amount stands out (Section 9: "big amount
// input"); it still scales with the system font size.
const AMOUNT_FONT_SIZE = 32;

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget + spacing.lg,
    borderWidth: 1,
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  currency: {
    ...typography.button,
    fontSize: AMOUNT_FONT_SIZE,
  },
  input: {
    ...typography.button,
    fontSize: AMOUNT_FONT_SIZE,
    flex: 1,
    paddingVertical: spacing.sm,
  },
});
