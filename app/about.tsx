import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppInfo } from '../src/hooks/useAppInfo';
import { useTheme } from '../src/hooks/useTheme';
import {
  APP_DESCRIPTION,
  COPYRIGHT,
  DEVELOPER,
  LICENSE_NAME,
  REPOSITORY_URL,
} from '../src/lib/about';
import { minTouchTarget, spacing } from '../src/theme/spacing';
import { typography } from '../src/theme/typography';

// The splash monograms: transparent, drawn for the light and dark
// backgrounds (scripts/branding/generate-assets.mjs).
const MONOGRAM_LIGHT = require('../assets/splash-icon.png');
const MONOGRAM_DARK = require('../assets/splash-icon-dark.png');

const LINK_FAILED = `Couldn’t open the link. The address is ${REPOSITORY_URL}`;

export default function AboutScreen() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { name, version } = useAppInfo();
  const [linkFailed, setLinkFailed] = useState(false);
  const mounted = useRef(true);
  const opening = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Only on a tap; one request at a time.
  const openRepository = async () => {
    if (opening.current) {
      return;
    }
    opening.current = true;
    setLinkFailed(false);
    try {
      await Linking.openURL(REPOSITORY_URL);
    } catch {
      if (mounted.current) setLinkFailed(true);
    } finally {
      opening.current = false;
    }
  };

  const card = [
    styles.card,
    { backgroundColor: colors.surface, borderColor: colors.border },
  ];

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + spacing.lg },
      ]}
    >
      <Stack.Screen options={{ title: 'About' }} />
      <View style={[card, styles.header]}>
        <Image
          source={isDark ? MONOGRAM_DARK : MONOGRAM_LIGHT}
          style={styles.monogram}
          accessible={false}
          importantForAccessibility="no"
        />
        <Text
          accessibilityRole="header"
          style={[styles.name, { color: colors.text }]}
        >
          {name}
        </Text>
        <Text style={[styles.body, { color: colors.textMuted }]}>
          {`Version ${version}`}
        </Text>
        <Text style={[styles.body, styles.center, { color: colors.text }]}>
          {APP_DESCRIPTION}
        </Text>
      </View>

      <View style={card}>
        <Text style={[styles.body, { color: colors.text }]}>
          {`Developer: ${DEVELOPER}`}
        </Text>
        <Text style={[styles.body, { color: colors.text }]}>
          {`License: ${LICENSE_NAME}`}
        </Text>
        <Text style={[styles.body, { color: colors.textMuted }]}>
          {COPYRIGHT}
        </Text>
      </View>

      <Pressable
        accessibilityRole="link"
        accessibilityLabel="GitHub repository"
        accessibilityHint={`Opens ${REPOSITORY_URL} in your browser`}
        onPress={() => {
          void openRepository();
        }}
        style={({ pressed }) => [
          card,
          styles.link,
          { opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <Ionicons name="logo-github" size={22} color={colors.text} />
        <View style={styles.linkText}>
          <Text style={[styles.title, { color: colors.text }]}>
            GitHub repository
          </Text>
          <Text style={[styles.body, { color: colors.accent }]}>
            {REPOSITORY_URL}
          </Text>
        </View>
        <Ionicons name="open-outline" size={20} color={colors.textMuted} />
      </Pressable>

      {linkFailed ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.body, { color: colors.text }]}
        >
          {LINK_FAILED}
        </Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.md,
    gap: spacing.md,
  },
  card: {
    gap: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: spacing.sm,
    padding: spacing.md,
  },
  header: {
    alignItems: 'center',
  },
  monogram: {
    width: 96,
    height: 96,
  },
  name: {
    ...typography.button,
    fontSize: 22,
  },
  title: {
    ...typography.button,
  },
  body: {
    ...typography.body,
  },
  center: {
    textAlign: 'center',
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: minTouchTarget,
  },
  linkText: {
    flex: 1,
  },
});
