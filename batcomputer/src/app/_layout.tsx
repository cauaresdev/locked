import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { JetBrainsMono_400Regular, JetBrainsMono_700Bold, useFonts } from '@expo-google-fonts/jetbrains-mono';
import { type ErrorBoundaryProps, Stack, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useSyncExternalStore } from 'react';
import { useColorScheme, View } from 'react-native';

import { clearToken, onUnauthorized } from '../auth';
import { ToastHost } from '../components/Toast';
import { Button, T } from '../components/ui';
import { configureNotifications } from '../notifications';
import { applyScheme, colors, resolveScheme, space, subscribeTheme, themePreference } from '../theme';

SplashScreen.preventAutoHideAsync();
configureNotifications();

/** A screen that crashes while rendering shows this instead of a blank app. */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: space.lg, gap: space.md, backgroundColor: colors.bg }}>
      <T variant="title" accessibilityRole="header">Algo deu errado nesta tela</T>
      <T variant="hint">Tente de novo; se continuar, feche e abra o app.</T>
      <Button label="Tentar de novo" onPress={retry} />
    </View>
  );
}

export default function RootLayout() {
  const router = useRouter();
  // Same rule as Kinetic: the palette follows the phone (or the choice in Ajustes), and a change
  // remounts the screens under a new key so every style is rebuilt in the new colors.
  const system = useColorScheme();
  const pref = useSyncExternalStore(subscribeTheme, themePreference);
  const scheme = resolveScheme(system);
  applyScheme(scheme);
  void pref;
  const [loaded, error] = useFonts({
    Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, JetBrainsMono_400Regular, JetBrainsMono_700Bold,
  });

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync();
  }, [loaded, error]);

  // Expired or revoked token: back to login.
  useEffect(
    () =>
      onUnauthorized(async () => {
        await clearToken();
        router.replace('/login');
      }),
    [router],
  );

  // Tapping a routine reminder opens the routine.
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      const route = r.notification.request.content.data?.route;
      if (route === '/routine' || route === '/today' || route === '/night') router.push(route);
      else if (typeof route === 'string' && /^\/mission\/[\w-]+$/.test(route)) router.push(route as `/mission/${string}`);
    });
    return () => sub.remove();
  }, [router]);

  if (!loaded && !error) return null;

  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <View key={scheme} style={{ flex: 1, backgroundColor: colors.bg }}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'fade' }}>
          {/* Modo Missão hides the rest of the day: full screen, no tab bar, no swipe back. */}
          <Stack.Screen name="mission/[id]" options={{ gestureEnabled: false, animation: 'slide_from_bottom' }} />
        </Stack>
        <ToastHost />
      </View>
    </>
  );
}
