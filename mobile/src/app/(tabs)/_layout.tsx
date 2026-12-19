import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import type { ColorValue } from 'react-native';

import { getToken } from '../../auth';
import { Icon, type IconName } from '../../components/Icon';
import { TabBar } from '../../components/TabBar';

const icon = (name: IconName) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Icon name={name} size={22} color={color} />;
  };

export default function TabLayout() {
  if (!getToken()) return <Redirect href="/login" />;
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        headerShown: false,
        // Hidden tabs stay mounted; frozen, they skip the renders that live BLE readings would cause.
        freezeOnBlur: true,
      }}
    >
      <Tabs.Screen name="today" options={{ title: 'Hoje', tabBarIcon: icon('home') }} />
      <Tabs.Screen name="nutrition" options={{ title: 'Nutrição', tabBarIcon: icon('apple') }} />
      <Tabs.Screen name="progress" options={{ title: 'Progresso', tabBarIcon: icon('chart') }} />
      <Tabs.Screen name="settings" options={{ title: 'Perfil', tabBarIcon: icon('user') }} />
      <Tabs.Screen
        name="early-bird"
        // Opened from Hoje, not from the tab bar. Not frozen: its zone voice cues are driven by
        // live HR renders and must keep speaking during the 30-min window on any other tab.
        options={{ href: null, title: 'Early Bird', freezeOnBlur: false }}
      />
    </Tabs>
  );
}
