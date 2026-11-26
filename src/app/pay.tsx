import { useLocalSearchParams } from 'expo-router';

import { Pay } from '@/screens/pay';

export default function PayRoute() {
  // The scanned string, byte for byte (SPEC.md section 6). Scan pushes it as `raw`.
  const { raw } = useLocalSearchParams<{ raw?: string }>();
  return <Pay raw={raw ?? ''} />;
}
