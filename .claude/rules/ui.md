---
paths:
  - "src/app/**"
  - "src/screens/**"
  - "src/components/**"
  - "src/theme/**"
---

# UI layer rules

UI files render. Every decision about data, money, time or validity lives in a service and reaches the screen through a hook.

- A UI file holds JSX, styles, and view state only (open or closed, focused field, animation values). A branch on business data (`balance < 0`, "is this QR valid") is a hook or service result the screen receives, such as `isOverspent`.
- Route files in `src/app/` read params and render one screen from `src/screens/`.
- Shared components take props and return callbacks. They read no hooks that touch services.
- Components: check the `expo-ui` skill first. Reach for `@expo/ui` universal (`Host`, `Column`, `Row`, `Text`, `Button`, `Switch`, `Picker`, `BottomSheet`, `List`, `FieldGroup`). `expo-image` for images. `@expo/ui` `List` is for short fixed groups; long or paged lists use `FlatList` or FlashList.
- Motion: Reanimated on the UI thread, with values from `src/theme/motion.ts` (durations, springs, press scale 0.985 on a 120 ms ease, no bounce). Reduce Motion swaps slides and springs for short crossfades (SPEC.md section 9). Animate `transform` and `opacity`, not layout size.
- Every screen renders all of its states: loading, empty, error with a retry, and ready.
- Colours come from theme tokens, never raw hex. Touch targets are at least 44 by 44. Icon-only buttons carry an `accessibilityLabel`.
- Width and text size (SPEC.md section 9, "Screen size and text size"): take gutters, columns and sizes that depend on width from `useLayout()` or `useContentColumn()`, and render text with `AppText` from `@/components/app-text`, never `Text` from `react-native`. Boxes that hold text use `minHeight`, not `height`, and text never scales with screen width.
- Haptics fire through one wrapper, one per action, with the table in SPEC.md section 9.
