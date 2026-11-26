// Placeholder Home. Replaced in P1 (SPEC.md section 7). Shows the setup works end to end:
// migrations ran and a setting was read through hook, service, and repository.
import { Button, Column, Host, Text } from '@expo/ui';

import { useSetting } from '@/hooks/use-setting';

export function Home() {
  const { state, retry } = useSetting('theme');

  return (
    <Host style={{ flex: 1 }} testID="home-screen">
      <Column spacing={12} style={{ padding: 20 }}>
        <Text textStyle={{ fontSize: 28, fontWeight: '600' }}>bapp</Text>
        <Text>This app holds no money.</Text>
        {state.status === 'ready' && <Text>{`Theme: ${state.value}`}</Text>}
        {state.status === 'error' && (
          <Column spacing={8}>
            <Text>{`Could not load settings. ${state.error.message}`}</Text>
            <Button onPress={retry}>Retry</Button>
          </Column>
        )}
      </Column>
    </Host>
  );
}
