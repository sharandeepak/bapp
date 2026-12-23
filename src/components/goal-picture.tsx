// The picture of a savings goal: a beach, peaks, a scooter or a home. Fills its parent.
import { Image, type ImageSource } from 'expo-image';
import { StyleSheet } from 'react-native';

import type { GoalKind } from '@/types/goal';

const PICTURES: Record<GoalKind, ImageSource> = {
  goa: require('../../assets/images/goals/goa.svg'),
  ladakh: require('../../assets/images/goals/ladakh.svg'),
  scooter: require('../../assets/images/goals/scooter.svg'),
  cushion: require('../../assets/images/goals/cushion.svg'),
};

export function GoalPicture({ kind }: { kind: GoalKind }) {
  return <Image source={PICTURES[kind]} contentFit="cover" style={StyleSheet.absoluteFill} accessible={false} />;
}
