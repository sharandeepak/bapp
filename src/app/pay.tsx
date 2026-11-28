import { useLocalSearchParams } from 'expo-router';

import { Pay } from '@/screens/pay';

export default function PayRoute() {
  // The scanned string byte for byte, or the link built from a typed UPI ID (SPEC.md section 6). Scan pushes it as `raw`.
  const { raw } = useLocalSearchParams<{ raw?: string }>();
  return <Pay raw={raw ?? ''} />;
}
