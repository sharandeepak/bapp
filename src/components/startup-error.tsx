import { Column, Host, Text } from '@expo/ui';

type Props = { message: string };

export function StartupError({ message }: Props) {
  return (
    <Host style={{ flex: 1 }} testID="startup-error">
      <Column spacing={8} style={{ padding: 20 }}>
        <Text textStyle={{ fontSize: 20, fontWeight: '600' }}>Could not open your data</Text>
        <Text>{message}</Text>
      </Column>
    </Host>
  );
}
