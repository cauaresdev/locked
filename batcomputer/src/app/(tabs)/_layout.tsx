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
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, freezeOnBlur: true }}>
      <Tabs.Screen name="today" options={{ title: 'Hoje', tabBarIcon: icon('home') }} />
      <Tabs.Screen name="routine" options={{ title: 'Rotina', tabBarIcon: icon('sunrise') }} />
      <Tabs.Screen name="night" options={{ title: 'Noite', tabBarIcon: icon('moon') }} />
      <Tabs.Screen name="settings" options={{ title: 'Ajustes', tabBarIcon: icon('settings') }} />
    </Tabs>
  );
}
