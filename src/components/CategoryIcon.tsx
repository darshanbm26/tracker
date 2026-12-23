import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, View } from 'react-native';

import { FALLBACK_CATEGORY_ICON, isIoniconName } from '../theme/categoryIcons';

type CategoryIconProps = {
  icon: string;
  color: string;
  size?: number;
  muted?: boolean;
};

// A category's icon on its colour. Decorative: the surrounding row or
// button carries the accessible label. A stored name that is not an
// Ionicons glyph is shown with a fallback icon; the stored value is never
// changed here.
export function CategoryIcon({
  icon,
  color,
  size = 36,
  muted = false,
}: CategoryIconProps) {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.circle,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
          opacity: muted ? 0.5 : 1,
        },
      ]}
    >
      <Ionicons
        name={isIoniconName(icon) ? icon : FALLBACK_CATEGORY_ICON}
        size={Math.round(size * 0.55)}
        // White on the palette colour, the same in both themes (the palette
        // itself is shared by both themes).
        color="#FFFFFF"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
