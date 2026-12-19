import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, space, themed } from '../theme';
import { Panel, ScreenHeader, Skeleton, T, TextLink } from './ui';

/** The frame of an Ajustes editor: back link, title, loading and error states. */
export function EditorScreen({ title, overline, loading, error, children }: {
  title: string; overline?: string; loading: boolean; error: string | null; children: ReactNode;
}) {
  const router = useRouter();
  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <TextLink label="‹ Ajustes" onPress={() => router.back()} accessibilityLabel="Voltar para Ajustes" />
          <ScreenHeader title={title} overline={overline} />
          {error && <Panel accent={colors.warning}><T color={colors.warning}>{error}</T></Panel>}
          {loading ? <Skeleton height={200} /> : children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, gap: space.xl, paddingBottom: space.xxl * 2 },
}));
