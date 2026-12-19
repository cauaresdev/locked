import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, type TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api } from '../api/client';
import { setToken } from '../auth';
import { Button, Field, T } from '../components/ui';
import { cancelRoutineReminders } from '../notifications';
import { clearLocalData, storeAthlete, storedAthlete } from '../storage';
import { colors, space, themed } from '../theme';

// Batcomputer has no sign-up of its own: it signs in to the Kinetic account, whose profile holds
// the wake time, sleep target and training time the day is built from.
export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<TextInput>(null);

  const valid = /\S+@\S+\.\S+/.test(email) && password.length >= 8;

  async function submit() {
    if (!valid || busy) return; // the keyboard's "go" bypasses the disabled button
    setBusy(true);
    setError(null);
    try {
      const auth = await api.login(email.trim(), password);
      if (!auth.athlete_id) {
        setError('Esta conta ainda não tem perfil. Termine o cadastro no Kinetic e entre de novo.');
        return;
      }
      // Nothing is committed until the profile loads, so a half-done login leaves no token behind.
      const athlete = await api.athlete(auth.athlete_id, auth.token);
      // Local data (queued ticks, the cached routine, reminders) belongs to its owner.
      if (storedAthlete()?.id !== athlete.id) {
        await cancelRoutineReminders();
        clearLocalData();
      }
      setToken(auth.token);
      storeAthlete(athlete);
      router.replace('/today');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha de conexão');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.root}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={{ gap: space.sm, marginBottom: space.lg }}>
            <T variant="display" style={{ fontSize: 40, lineHeight: 44, letterSpacing: 1 }}>BATCOMPUTER</T>
            <T variant="label">Entre com a sua conta do Kinetic</T>
          </View>
          <Field label="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address"
            autoComplete="email" textContentType="emailAddress" autoCorrect={false} returnKeyType="next"
            submitBehavior="submit" onSubmitEditing={() => passwordRef.current?.focus()} />
          <Field ref={passwordRef} label="Senha" value={password} onChangeText={setPassword} secureTextEntry
            autoComplete="current-password" textContentType="password" autoCorrect={false} returnKeyType="go"
            onSubmitEditing={submit} />
          {error && <T color={colors.warning}>{error}</T>}
          <Button label={busy ? 'Conectando…' : 'Entrar'} onPress={submit} disabled={!valid || busy} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.xl, gap: space.lg, paddingTop: space.xxl * 2 },
}));
