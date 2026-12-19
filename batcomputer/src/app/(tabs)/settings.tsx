import { useRouter } from 'expo-router';
import { useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api } from '../../api/client';
import { clearToken } from '../../auth';
import { Button, Chip, ListRow, Panel, Row, ScreenHeader, T } from '../../components/ui';
import { useVoice } from '../../hooks/useVoice';
import { cancelRoutineReminders } from '../../notifications';
import { clearLocalData, pendingRoutineChecks, storedAthlete } from '../../storage';
import { flushRoutine } from '../../sync';
import { colors, setThemePreference, space, subscribeTheme, themed, themePreference, type ThemePreference } from '../../theme';

const THEME_OPTIONS: [ThemePreference, string][] = [['system', 'Sistema'], ['light', 'Claro'], ['dark', 'Escuro']];

export default function Settings() {
  const router = useRouter();
  const theme = useSyncExternalStore(subscribeTheme, themePreference);
  const [busy, setBusy] = useState(false);
  const athlete = storedAthlete();
  const voice = useVoice();

  async function signOut() {
    setBusy(true);
    // Ticks made offline go up first if they can; whatever is still queued is lost with the sign-out.
    if (athlete) await flushRoutine(athlete.id).catch(() => 0);
    try {
      await api.logout();
    } catch {
      // Signed out on this phone either way; the token expires on the server by itself.
    }
    await cancelRoutineReminders();
    await clearToken();
    clearLocalData();
    router.replace('/login');
  }

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <ScreenHeader title="Ajustes" />
        <Panel>
          <T variant="title">O dia</T>
          <ListRow title="Blocos fixos" caption="Aulas, deslocamentos e o que se repete toda semana"
            onPress={() => router.push('/fixed-blocks')} />
          <ListRow title="Regras" caption="Se X, então Y: o que fazer quando o dia sai do trilho"
            onPress={() => router.push('/rules')} />
          <ListRow title="Checklist" caption="O ambiente, conferido antes do Modo Missão"
            onPress={() => router.push('/checklist')} />
        </Panel>
        <Panel>
          <T variant="title">Aparência</T>
          <Row>
            {THEME_OPTIONS.map(([v, label]) => (
              <Chip key={v} label={label} selected={theme === v} onPress={() => setThemePreference(v)} style={{ flex: 1 }}
                accessibilityLabel={`Tema ${label}`} />
            ))}
          </Row>
          <T variant="hint">Mesma paleta do Kinetic. “Sistema” acompanha o celular.</T>
        </Panel>
        <Panel>
          <T variant="title">Voz</T>
          <T variant="hint">A voz guia a mobilidade e a respiração da noite.</T>
          <Button tone="secondary" label={voice.muted ? 'Ligar a voz' : 'Desligar a voz'} onPress={voice.toggle} />
        </Panel>
        <Panel>
          <T variant="title">Conta</T>
          <T variant="hint">{athlete ? `Conectado ao Kinetic como ${athlete.name}.` : 'Conectado ao Kinetic.'}</T>
          {pendingRoutineChecks().length > 0 && (
            <T variant="hint" color={colors.warning}>Há marcações da rotina ainda não enviadas. Saia com internet para não perdê-las.</T>
          )}
          <Button label={busy ? 'Saindo…' : 'Sair'} tone="secondary" onPress={signOut} disabled={busy} />
        </Panel>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, gap: space.xl },
}));
