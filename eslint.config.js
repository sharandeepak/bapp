// https://docs.expo.dev/guides/using-eslint/
// Layer boundaries from CLAUDE.md are enforced here. Fix the code, do not loosen a rule.
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

const UI_LAYERS = ['@/screens', '@/screens/*', '@/components', '@/components/*', '@/app', '@/app/*'];

const banGroups = (groups) => ({
  'no-restricted-imports': ['error', { patterns: groups.map(([group, message]) => ({ group, message })) }],
});

// Import fence for UI files. Text from react-native is banned so every label gets its type-scale
// cap (SPEC.md section 9, "Screen size and text size"); `allowText` is for the two exceptions.
const uiImports = ({ allowText }) => ({
  'no-restricted-imports': [
    'error',
    {
      paths: [
        {
          name: 'react-native',
          importNames: ['Image', 'Button', 'Switch', 'Modal', 'Animated', 'TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback'],
          message: 'Use the Expo equivalent: expo-image, @expo/ui Button/Switch/BottomSheet, react-native-reanimated, or Pressable with a Reanimated press scale.',
        },
        ...(allowText ? [] : [{ name: 'react-native', importNames: ['Text'], message: 'Use the shared text component, AppText from @/components/app-text.' }]),
      ],
      patterns: [
        { group: ['@/services', '@/services/*'], message: 'UI must not call services. Use a hook from @/hooks.' },
        { group: ['@/repositories', '@/repositories/*', 'drizzle-orm', 'drizzle-orm/*', 'expo-sqlite'], message: 'UI must not touch storage. Use a hook from @/hooks.' },
      ],
    },
  ],
});

module.exports = defineConfig([
  expoConfig,
  { ignores: ['dist/*', 'drizzle/*', 'playwright-report/*', 'test-results/*', '.expo/*', '.claude/worktrees/*'] },

  // UI: routes, screens, components. Render only. Data comes from hooks.
  {
    files: ['src/app/**', 'src/screens/**', 'src/components/**'],
    rules: uiImports({ allowText: false }),
  },
  // The shared text component wraps Text. The startup error screen renders before the theme loads.
  {
    files: ['src/components/app-text.tsx', 'src/components/startup-error.tsx'],
    rules: uiImports({ allowText: true }),
  },

  // Hooks: React glue between UI and services.
  {
    files: ['src/hooks/**'],
    rules: banGroups([
      [['@/repositories', '@/repositories/*', 'drizzle-orm', 'drizzle-orm/*', 'expo-sqlite'], 'Hooks call services, never repositories.'],
      [UI_LAYERS, 'Hooks must not import UI.'],
    ]),
  },

  // Services: business logic. Plain TypeScript, no React, Expo, or ORM.
  {
    files: ['src/services/**'],
    ignores: ['src/services/**/*.test.ts'],
    rules: {
      ...banGroups([
        [['react', 'react-native', 'react-native-*', 'expo', 'expo-*', '@expo/*'], 'Services are plain TypeScript. Move device or UI code to a repository or hook.'],
        [['drizzle-orm', 'drizzle-orm/*', 'better-sqlite3'], 'Services must not query the database. Add a repository method.'],
        [['@/repositories/*/*'], 'Import the repository interface (@/repositories/<name>), not an implementation.'],
        [['@/hooks', '@/hooks/*', '@/providers', '@/providers/*', ...UI_LAYERS], 'Services must not import React layers.'],
      ]),
      'no-restricted-syntax': [
        'error',
        { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: 'Take the time from a Clock parameter.' },
        { selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']", message: 'Take the time from a Clock parameter.' },
      ],
    },
  },
  { files: ['src/services/clock.ts'], rules: { 'no-restricted-syntax': 'off' } },

  // Lib: pure helpers every layer may use (money, periods). Imports only types.
  {
    files: ['src/lib/**'],
    rules: banGroups([
      [['@/app', '@/app/*', '@/screens', '@/screens/*', '@/components', '@/components/*', '@/hooks', '@/hooks/*', '@/services', '@/services/*', '@/repositories', '@/repositories/*', '@/providers', '@/providers/*', 'react', 'react-native', 'expo', 'expo-*', 'drizzle-orm', 'drizzle-orm/*'], 'Lib is pure TypeScript. It may import only @/types.'],
    ]),
  },

  // Testing helpers: only test files import them.
  {
    files: ['src/app/**', 'src/screens/**', 'src/components/**', 'src/hooks/**', 'src/providers/**'],
    rules: { 'no-restricted-syntax': ['error', { selector: "ImportDeclaration[source.value=/^@\\/testing/]", message: 'Test helpers are for *.test.ts files only.' }] },
  },

  // Repositories: database queries and third-party or device calls. No UI, no business rules.
  {
    files: ['src/repositories/**'],
    rules: banGroups([
      [['react', 'react-native'], 'Repositories hold no UI.'],
      [['@/services', '@/services/*', '@/hooks', '@/hooks/*', '@/providers', '@/providers/*', ...UI_LAYERS], 'Repositories must not depend on services or React layers.'],
    ]),
  },

  // SPEC.md section 5, bank email privacy: email text is never logged. Android keeps console output
  // in the system log, so app code has no console calls at all. src/services/email-privacy.test.ts
  // checks the same at run time.
  { files: ['src/**'], ignores: ['src/**/*.test.ts', 'src/**/*.test.tsx'], rules: { 'no-console': 'error' } },
]);
