import { router } from 'expo-router';
import { type BottomTabBarProps, Tabs } from 'expo-router/js-tabs';

import { FloatingNav, type NavTab } from '@/components/floating-nav';
import { useReview } from '@/hooks/use-review';

const ROUTE_FOR_TAB: Record<NavTab, string> = {
  home: 'index',
  review: 'review',
  activity: 'activity',
  subscriptions: 'subscriptions',
};

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="review" />
      <Tabs.Screen name="activity" />
      <Tabs.Screen name="subscriptions" />
    </Tabs>
  );
}

/** Adapts the tab navigator to FloatingNav's props. */
function TabBar({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const review = useReview();
  const activeRoute = state.routes[state.index]?.name;
  const activeTab = (Object.keys(ROUTE_FOR_TAB) as NavTab[]).find((tab) => ROUTE_FOR_TAB[tab] === activeRoute) ?? 'home';

  const onTabPress = (tab: NavTab) => {
    const route = state.routes.find((r) => r.name === ROUTE_FOR_TAB[tab]);
    if (!route) return;
    const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (tab !== activeTab && !event.defaultPrevented) navigateToTab(route.key);
  };

  return (
    <FloatingNav
      activeTab={activeTab}
      // Unmatched bank debits (SPEC.md F3). The badge stays hidden while loading or on error.
      reviewCount={review.state.status === 'ready' ? review.state.data.length : 0}
      bottomInset={insets.bottom}
      onTabPress={onTabPress}
      onScanPress={() => router.push('/scan')}
    />
  );
}
