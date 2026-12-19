import { Image, View, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native';

import { colors, radius } from '../theme';
import { Icon } from './Icon';

// Only the guided routine shows exercise photos here, so only its photo ships with this app
// (from free-exercise-db, public domain, the same file Kinetic uses).
const FRAMES: Record<string, number> = {
  worlds_greatest_stretch: require('../../assets/exercises/worlds_greatest_stretch_0.webp'),
};

const ASPECT = 1.5; // the photos are 3:2

export function ExerciseThumb({
  exerciseId,
  size = 56,
  width,
  radius: r = radius.sm,
  placeholder = true,
}: {
  exerciseId: string;
  size?: number; // height
  width?: number;
  radius?: number;
  placeholder?: boolean;
}) {
  const frame = FRAMES[exerciseId];
  const box = { width: width ?? size * ASPECT, height: size, borderRadius: r, backgroundColor: colors.surfaceHigh };
  if (!frame) {
    if (!placeholder) return null;
    return (
      <View style={[box, { alignItems: 'center', justifyContent: 'center' }] as StyleProp<ViewStyle>} accessible={false}>
        <Icon name="dumbbell" size={Math.min(28, size * 0.4)} color={colors.textFaint} />
      </View>
    );
  }
  return <Image source={frame} accessibilityIgnoresInvertColors accessible={false} resizeMode="cover" style={box as StyleProp<ImageStyle>} />;
}
