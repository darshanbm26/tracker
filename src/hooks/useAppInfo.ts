// The app's name and version for About (task T9.1), from the project
// configuration embedded in the app: Constants.expoConfig (app.json in Expo
// Go and in standalone builds). Not expo-application, which in Expo Go
// reports Expo Go's own version. Validation and fallbacks: src/lib/about.ts.

import Constants from 'expo-constants';
import { useMemo } from 'react';

import { appInfo, type AppInfo } from '../lib/about';

export function useAppInfo(): AppInfo {
  return useMemo(() => appInfo(Constants.expoConfig), []);
}
