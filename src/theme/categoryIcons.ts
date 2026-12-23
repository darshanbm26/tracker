// Icons offered for categories (docs/ARCHITECTURE.md, Sections 5 and 7.1):
// Ionicons only, the app's single icon set. The list starts with every icon
// used by the default categories (src/db/seed.ts).

import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';

export type IoniconName = ComponentProps<typeof Ionicons>['name'];

export type CategoryIconOption = { name: IoniconName; label: string };

export const categoryIcons: readonly CategoryIconOption[] = [
  // Default categories.
  { name: 'briefcase-outline', label: 'Briefcase' },
  { name: 'school-outline', label: 'School' },
  { name: 'people-outline', label: 'People' },
  { name: 'return-down-back-outline', label: 'Return' },
  { name: 'pricetag-outline', label: 'Price tag' },
  { name: 'add-circle-outline', label: 'Plus' },
  { name: 'key-outline', label: 'Key' },
  { name: 'restaurant-outline', label: 'Restaurant' },
  { name: 'fast-food-outline', label: 'Fast food' },
  { name: 'cart-outline', label: 'Cart' },
  { name: 'heart-outline', label: 'Heart' },
  { name: 'medkit-outline', label: 'Medical kit' },
  { name: 'bus-outline', label: 'Bus' },
  { name: 'bag-handle-outline', label: 'Shopping bag' },
  { name: 'receipt-outline', label: 'Receipt' },
  { name: 'phone-portrait-outline', label: 'Phone' },
  { name: 'ellipsis-horizontal-circle-outline', label: 'More' },
  // Others.
  { name: 'home-outline', label: 'Home' },
  { name: 'cafe-outline', label: 'Coffee' },
  { name: 'pizza-outline', label: 'Pizza' },
  { name: 'beer-outline', label: 'Drinks' },
  { name: 'car-outline', label: 'Car' },
  { name: 'bicycle-outline', label: 'Bicycle' },
  { name: 'train-outline', label: 'Train' },
  { name: 'airplane-outline', label: 'Flight' },
  { name: 'bed-outline', label: 'Stay' },
  { name: 'fitness-outline', label: 'Health' },
  { name: 'barbell-outline', label: 'Gym' },
  { name: 'shirt-outline', label: 'Clothes' },
  { name: 'gift-outline', label: 'Gift' },
  { name: 'game-controller-outline', label: 'Games' },
  { name: 'film-outline', label: 'Movies' },
  { name: 'musical-notes-outline', label: 'Music' },
  { name: 'book-outline', label: 'Books' },
  { name: 'laptop-outline', label: 'Laptop' },
  { name: 'wifi-outline', label: 'Internet' },
  { name: 'flash-outline', label: 'Electricity' },
  { name: 'water-outline', label: 'Water' },
  { name: 'flame-outline', label: 'Gas' },
  { name: 'construct-outline', label: 'Repairs' },
  { name: 'paw-outline', label: 'Pets' },
  { name: 'card-outline', label: 'Card' },
  { name: 'cash-outline', label: 'Cash' },
  { name: 'wallet-outline', label: 'Wallet' },
  { name: 'trending-up-outline', label: 'Growth' },
  { name: 'business-outline', label: 'Business' },
  { name: 'person-outline', label: 'Person' },
  { name: 'help-circle-outline', label: 'Other' },
];

// The icon shown when a stored name is not an Ionicons glyph.
export const FALLBACK_CATEGORY_ICON: IoniconName = 'pricetag-outline';

// True if `name` is an existing Ionicons glyph (curated or not).
export function isIoniconName(name: string): name is IoniconName {
  return Object.prototype.hasOwnProperty.call(Ionicons.glyphMap, name);
}

export function isCuratedIcon(name: string): boolean {
  return categoryIcons.some((option) => option.name === name);
}
