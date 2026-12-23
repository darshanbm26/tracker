import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router/js-tabs';
import type { ComponentProps } from 'react';

import { useTheme } from '../../src/hooks/useTheme';

type TabIconProps = {
  name: ComponentProps<typeof Ionicons>['name'];
  focused: boolean;
  size: number;
};

function TabIcon({ name, focused, size }: TabIconProps) {
  const { colors } = useTheme();
  return (
    <Ionicons
      name={name}
      size={size}
      color={focused ? colors.accent : colors.textMuted}
    />
  );
}

export default function TabLayout() {
  const { colors } = useTheme();

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textMuted,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ focused, size }) => (
            <TabIcon name="home-outline" focused={focused} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="transactions"
        options={{
          title: 'Transactions',
          tabBarIcon: ({ focused, size }) => (
            <TabIcon name="list-outline" focused={focused} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="lending"
        options={{
          title: 'Lending',
          tabBarIcon: ({ focused, size }) => (
            <TabIcon name="people-outline" focused={focused} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ focused, size }) => (
            <TabIcon name="settings-outline" focused={focused} size={size} />
          ),
        }}
      />
    </Tabs>
  );
}
