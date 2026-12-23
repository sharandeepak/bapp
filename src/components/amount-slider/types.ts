export type AmountSliderProps = {
  value: number;
  min: number;
  max: number;
  step: number;
  /** Called once per new step. */
  onChange: (value: number) => void;
  accessibilityLabel: string;
  testID?: string;
};
