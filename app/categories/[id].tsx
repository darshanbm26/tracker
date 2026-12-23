import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CategoryIcon } from '../../src/components/CategoryIcon';
import {
  useCategories,
  type Category,
  type CategoryErrorCode,
  type CategoryUpdate,
} from '../../src/hooks/useCategories';
import { useTheme } from '../../src/hooks/useTheme';
import {
  isDuplicateName,
  nameLength,
  NAME_MAX_LENGTH,
} from '../../src/lib/categories';
import {
  categoryIcons,
  FALLBACK_CATEGORY_ICON,
  isCuratedIcon,
  isIoniconName,
  type CategoryIconOption,
  type IoniconName,
} from '../../src/theme/categoryIcons';
import { categoryColors, type CategoryColor } from '../../src/theme/colors';
import { minTouchTarget, spacing } from '../../src/theme/spacing';
import { typography } from '../../src/theme/typography';

// Reserved route id for creating a category; UUIDs never equal it.
const NEW_ID = 'new';

type CategoryType = Category['type'];

const TYPES: { value: CategoryType; label: string }[] = [
  { value: 'credit', label: 'Credit' },
  { value: 'debit', label: 'Debit' },
  { value: 'both', label: 'Both' },
];

const COLOR_NAMES: Record<CategoryColor, string> = {
  '#0F9488': 'Teal',
  '#0891B2': 'Cyan',
  '#2563EB': 'Blue',
  '#7C3AED': 'Violet',
  '#9333EA': 'Purple',
  '#DB2777': 'Pink',
  '#EA580C': 'Orange',
  '#D97706': 'Amber',
  '#A16207': 'Brown',
  '#64748B': 'Slate',
};

const NOT_CHANGED = 'Nothing was changed.';

export default function CategoryScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ id: string; type?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const isNew = id === NEW_ID;
  const categoriesState = useCategories();
  const { status, error, categories, inUseIds, reload } = categoriesState;
  const existing = isNew
    ? undefined
    : categories.find((category) => category.id === id);
  // Set when an action succeeded and the screen is going back, so the
  // refreshed state (for example, a deleted category) is not shown while
  // the screen closes.
  const [closing, setClosing] = useState(false);

  const title = isNew ? 'New category' : 'Edit category';
  const header = <Stack.Screen options={{ title }} />;

  if (closing) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        {header}
      </View>
    );
  }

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
            <Text style={[styles.centerText, { color: colors.text }]}>
              {error === 'refresh_after_change'
                ? 'Your change was saved, but the category couldn’t be reloaded.'
                : 'The category couldn’t be loaded.'}
            </Text>
            <Button label="Try again" onPress={reload} />
          </>
        )}
      </View>
    );
  }

  if (!isNew && existing === undefined) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        {header}
        <Text style={[styles.centerText, { color: colors.text }]}>
          This category no longer exists.
        </Text>
        <Button label="Back to categories" onPress={() => router.back()} />
      </View>
    );
  }

  return (
    <>
      {header}
      <CategoryForm
        key={id}
        category={existing}
        initialType={params.type === 'credit' ? 'credit' : 'debit'}
        categories={categories}
        isInUse={existing !== undefined && inUseIds.has(existing.id)}
        actions={categoriesState}
        onClose={() => {
          setClosing(true);
          router.back();
        }}
      />
    </>
  );
}

type CategoryFormProps = {
  // Undefined when creating.
  category: Category | undefined;
  initialType: CategoryType;
  categories: readonly Category[];
  isInUse: boolean;
  actions: ReturnType<typeof useCategories>;
  onClose: () => void;
};

type FieldErrors = { name?: string; type?: string; form?: string };

function CategoryForm({
  category,
  initialType,
  categories,
  isInUse,
  actions,
  onClose,
}: CategoryFormProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { busy } = actions;

  const [name, setName] = useState(category?.name ?? '');
  const [type, setType] = useState<CategoryType>(category?.type ?? initialType);
  // null keeps the stored value: an edit never rewrites a colour or icon the
  // user did not pick.
  const [colorChoice, setColorChoice] = useState<CategoryColor | null>(
    category === undefined ? categoryColors[0] : null,
  );
  const [iconChoice, setIconChoice] = useState<IoniconName | null>(
    category === undefined ? FALLBACK_CATEGORY_ICON : null,
  );
  const [touched, setTouched] = useState(false);
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});
  const [gone, setGone] = useState(false);
  // Set once an action has succeeded and the screen is closing, so later
  // taps do nothing.
  const done = useRef(false);

  const color = colorChoice ?? category?.color ?? categoryColors[0];
  const icon = iconChoice ?? category?.icon ?? FALLBACK_CATEGORY_ICON;
  const storedIcon = category?.icon;
  const storedIconInvalid =
    storedIcon !== undefined && !isIoniconName(storedIcon);

  const length = nameLength(name);
  const nameError =
    length === 0
      ? touched
        ? 'Enter a name.'
        : undefined
      : length > NAME_MAX_LENGTH
        ? `Use ${NAME_MAX_LENGTH} characters or fewer.`
        : isDuplicateName(categories, name, type, category?.id)
          ? `A ${typeLabel(type)} category with this name already exists. Archived categories count too.`
          : undefined;
  const nameValid = length > 0 && length <= NAME_MAX_LENGTH && !nameError;

  const changes: CategoryUpdate = {};
  if (category !== undefined) {
    if (name.trim() !== category.name) {
      changes.name = name.trim();
    }
    if (type !== category.type) {
      changes.type = type;
    }
    if (colorChoice !== null && colorChoice !== category.color) {
      changes.color = colorChoice;
    }
    if (iconChoice !== null && iconChoice !== category.icon) {
      changes.icon = iconChoice;
    }
  }
  const hasChanges = category === undefined || Object.keys(changes).length > 0;
  const canSave = nameValid && hasChanges && !busy;

  const iconOptions: readonly CategoryIconOption[] =
    storedIcon !== undefined &&
    isIoniconName(storedIcon) &&
    !isCuratedIcon(storedIcon)
      ? [{ name: storedIcon, label: 'Current icon' }, ...categoryIcons]
      : categoryIcons;

  const close = () => {
    done.current = true;
    onClose();
  };

  const showFailure = (
    error: CategoryErrorCode,
    field: string | undefined,
    action: string,
  ) => {
    if (error === 'busy') {
      return;
    }
    if (error === 'not_found') {
      setGone(true);
    } else if (error === 'duplicate') {
      setServerErrors({
        name: `A ${typeLabel(type)} category with this name already exists. Archived categories count too.`,
      });
    } else if (error === 'incompatible_category' && field === 'type') {
      setServerErrors({
        type: 'Existing transactions or budgets need this category’s current type.',
      });
    } else {
      setServerErrors({
        form: `The category couldn’t be ${action}. ${NOT_CHANGED}`,
      });
    }
  };

  const save = () => {
    if (done.current || !canSave) {
      return;
    }
    setServerErrors({});
    const result =
      category === undefined
        ? actions.create({
            name: name.trim(),
            type,
            color: colorChoice ?? categoryColors[0],
            icon: iconChoice ?? FALLBACK_CATEGORY_ICON,
          })
        : actions.update(category.id, changes);
    if (result.ok) {
      close();
    } else {
      showFailure(result.error, result.field, 'saved');
    }
  };

  const setArchived = (isArchived: boolean) => {
    if (done.current || category === undefined) {
      return;
    }
    setServerErrors({});
    const result = actions.setArchived(category.id, isArchived);
    if (result.ok) {
      close();
    } else {
      showFailure(
        result.error,
        result.field,
        isArchived ? 'archived' : 'unarchived',
      );
    }
  };

  const remove = () => {
    if (done.current || category === undefined) {
      return;
    }
    setServerErrors({});
    const result = actions.remove(category.id);
    if (result.ok) {
      close();
    } else if (result.error === 'in_use') {
      // It became used after this screen loaded; the repository refused.
      Alert.alert(
        'This category is in use',
        category.isArchived
          ? 'It can’t be deleted because transactions or budgets use it. Nothing was changed.'
          : 'It can’t be deleted because transactions or budgets use it. Nothing was changed. Archive it instead?',
        category.isArchived
          ? [{ text: 'OK' }]
          : [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Archive', onPress: () => setArchived(true) },
            ],
      );
    } else {
      showFailure(result.error, result.field, 'deleted');
    }
  };

  const confirmDelete = () => {
    if (done.current || category === undefined) {
      return;
    }
    Alert.alert(
      'Delete category?',
      `“${category.name}” will be deleted. This can’t be undone in the app.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: remove },
      ],
    );
  };

  if (gone) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={[styles.centerText, { color: colors.text }]}>
          This category no longer exists.
        </Text>
        <Button label="Back to categories" onPress={() => router.back()} />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[
        styles.form,
        { paddingBottom: insets.bottom + spacing.lg },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      {serverErrors.form !== undefined ? (
        <ErrorText message={serverErrors.form} />
      ) : null}

      <View style={styles.field}>
        <View style={styles.labelRow}>
          <Text style={[styles.label, { color: colors.text }]}>Name</Text>
          <Text
            style={[
              styles.counter,
              {
                color:
                  length > NAME_MAX_LENGTH ? colors.text : colors.textMuted,
              },
            ]}
            accessibilityLabel={`${length} of ${NAME_MAX_LENGTH} characters`}
          >
            {length}/{NAME_MAX_LENGTH}
          </Text>
        </View>
        <TextInput
          accessibilityLabel="Name"
          value={name}
          onChangeText={(text) => {
            setName(text);
            setTouched(true);
            setServerErrors({});
          }}
          autoCapitalize="sentences"
          autoCorrect={false}
          returnKeyType="done"
          placeholder="Category name"
          placeholderTextColor={colors.textMuted}
          style={[
            styles.input,
            {
              color: colors.text,
              borderColor: colors.border,
              backgroundColor: colors.surface,
            },
          ]}
        />
        {nameError !== undefined ? (
          <ErrorText message={nameError} />
        ) : serverErrors.name !== undefined ? (
          <ErrorText message={serverErrors.name} />
        ) : null}
      </View>

      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>Type</Text>
        <View accessibilityRole="radiogroup" style={styles.segments}>
          {TYPES.map((option) => {
            const selected = option.value === type;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={option.label}
                onPress={() => {
                  setType(option.value);
                  setServerErrors({});
                }}
                style={[
                  styles.segment,
                  {
                    borderColor: selected ? colors.accent : colors.border,
                    backgroundColor: selected ? colors.accent : colors.surface,
                  },
                ]}
              >
                {selected ? (
                  <Ionicons
                    name="checkmark"
                    size={18}
                    color={colors.onAccent}
                  />
                ) : null}
                <Text
                  style={[
                    styles.segmentLabel,
                    { color: selected ? colors.onAccent : colors.text },
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {serverErrors.type !== undefined ? (
          <ErrorText message={serverErrors.type} />
        ) : null}
      </View>

      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>Colour</Text>
        <View accessibilityRole="radiogroup" style={styles.grid}>
          {categoryColors.map((option) => {
            const selected = option === color;
            return (
              <Pressable
                key={option}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={COLOR_NAMES[option]}
                onPress={() => setColorChoice(option)}
                style={[
                  styles.swatchTarget,
                  {
                    borderColor: selected ? colors.text : 'transparent',
                  },
                ]}
              >
                <View style={[styles.swatch, { backgroundColor: option }]}>
                  {selected ? (
                    <Ionicons name="checkmark" size={20} color="#FFFFFF" />
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>Icon</Text>
        {storedIconInvalid && iconChoice === null ? (
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            The saved icon isn’t available, so a price tag is shown. It stays
            saved until you choose another icon.
          </Text>
        ) : null}
        <View accessibilityRole="radiogroup" style={styles.grid}>
          {iconOptions.map((option) => {
            const selected =
              option.name === icon &&
              !(storedIconInvalid && iconChoice === null);
            return (
              <Pressable
                key={option.name}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={option.label}
                onPress={() => setIconChoice(option.name)}
                style={[
                  styles.iconTarget,
                  {
                    borderColor: selected ? colors.accent : colors.border,
                    borderWidth: selected ? 2 : StyleSheet.hairlineWidth,
                  },
                ]}
              >
                <CategoryIcon icon={option.name} color={color} size={32} />
                {selected ? (
                  <View
                    style={[
                      styles.iconCheck,
                      { backgroundColor: colors.accent },
                    ]}
                  >
                    <Ionicons
                      name="checkmark"
                      size={12}
                      color={colors.onAccent}
                    />
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.actions}>
        <View style={styles.actionSlot}>
          <Button label="Cancel" onPress={() => router.back()} />
        </View>
        <View style={styles.actionSlot}>
          <Button label="Save" primary disabled={!canSave} onPress={save} />
        </View>
      </View>

      {category !== undefined ? (
        <View style={[styles.manage, { borderTopColor: colors.border }]}>
          <Button
            label={category.isArchived ? 'Unarchive' : 'Archive'}
            accessibilityHint={
              category.isArchived
                ? 'Shows the category in pickers again'
                : 'Hides the category from pickers but keeps it for history'
            }
            disabled={busy}
            onPress={() => setArchived(!category.isArchived)}
          />
          {isInUse ? (
            <Text style={[styles.hint, { color: colors.textMuted }]}>
              Transactions or budgets use this category, so it can’t be deleted.
              {category.isArchived ? '' : ' Archive it instead.'}
            </Text>
          ) : (
            <Button
              label="Delete"
              icon="trash-outline"
              disabled={busy}
              onPress={confirmDelete}
            />
          )}
        </View>
      ) : null}
    </ScrollView>
  );
}

function typeLabel(type: CategoryType): string {
  return type === 'both' ? '“Both”' : type;
}

function ErrorText({ message }: { message: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.error} accessibilityLiveRegion="polite">
      <Ionicons name="alert-circle-outline" size={18} color={colors.text} />
      <Text style={[styles.errorText, { color: colors.text }]}>{message}</Text>
    </View>
  );
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  icon?: 'trash-outline';
  accessibilityHint?: string;
};

function Button({
  label,
  onPress,
  primary = false,
  disabled = false,
  icon,
  accessibilityHint,
}: ButtonProps) {
  const { colors } = useTheme();
  const foreground = primary ? colors.onAccent : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: primary ? colors.accent : colors.surface,
          borderColor: primary ? colors.accent : colors.border,
          opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
        },
      ]}
    >
      {icon !== undefined ? (
        <Ionicons name={icon} size={18} color={foreground} />
      ) : null}
      <Text style={[styles.buttonLabel, { color: foreground }]}>{label}</Text>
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
  centerText: {
    ...typography.body,
    textAlign: 'center',
  },
  form: {
    padding: spacing.md,
    gap: spacing.lg,
  },
  field: {
    gap: spacing.sm,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: {
    ...typography.button,
  },
  counter: {
    ...typography.body,
  },
  input: {
    ...typography.body,
    minHeight: minTouchTarget,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  segments: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  segment: {
    flex: 1,
    flexDirection: 'row',
    gap: spacing.xs,
    minHeight: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  segmentLabel: {
    ...typography.button,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  swatchTarget: {
    width: minTouchTarget + spacing.xs,
    height: minTouchTarget + spacing.xs,
    borderRadius: (minTouchTarget + spacing.xs) / 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatch: {
    width: minTouchTarget - spacing.xs,
    height: minTouchTarget - spacing.xs,
    borderRadius: (minTouchTarget - spacing.xs) / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconTarget: {
    width: minTouchTarget + spacing.sm,
    height: minTouchTarget + spacing.sm,
    borderRadius: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCheck: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: {
    ...typography.body,
  },
  error: {
    flexDirection: 'row',
    gap: spacing.xs,
    alignItems: 'flex-start',
  },
  errorText: {
    ...typography.body,
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionSlot: {
    flex: 1,
  },
  manage: {
    gap: spacing.md,
    paddingTop: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  button: {
    flexDirection: 'row',
    gap: spacing.xs,
    minHeight: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  buttonLabel: {
    ...typography.button,
  },
});
