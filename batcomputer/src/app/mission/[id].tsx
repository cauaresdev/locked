import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { CommandBlock, CommandDay, Rule } from '../../api/types';
import { BlockActions, type Outcome } from '../../components/BlockActions';
import { Sheet } from '../../components/Sheet';
import { Button, Checkbox, Panel, ProgressBar, T } from '../../components/ui';
import { cachedDay, emptyDay, recordRuleUse, saveBlock } from '../../command';
import { clock, isoDay } from '../../engine/day';
import { duration, KIND_LABEL } from '../../engine/labels';
import { missionClock, workedMinutes } from '../../engine/mission';
import { useVoice } from '../../hooks/useVoice';
import { cancelMissionEnd, scheduleMissionEnd } from '../../notifications';
import { activeMission, setActiveMission, storedAthlete } from '../../storage';
import { colors, space, themed } from '../../theme';

const KEEP_AWAKE_TAG = 'mission';

// Modo Missão: only the active block on screen. Before the timer, a 10-second environment checklist;
// during it, the "if X, then Y" rules one tap away; at the end, how it went.
export default function Mission() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const voice = useVoice();
  const athleteId = storedAthlete()?.id;

  const [found] = useState(() => findBlock(id));
  const [day, setDay] = useState<CommandDay | null>(found?.day ?? null);
  const block = day?.blocks.find((b) => b.id === id) ?? null;
  const resumed = activeMission();
  const [startedAt, setStartedAt] = useState<string | null>(
    resumed?.blockId === id ? resumed.startedAt : block?.started_at && block.status === 'planned' ? block.started_at : null);
  const [checked, setChecked] = useState<Set<number>>(() => new Set());
  const [now, setNow] = useState(() => Date.now());
  const [rulesOpen, setRulesOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const [used, setUsed] = useState<Set<string>>(() => new Set());
  const announced = useRef(false);

  const checklist = day?.checklist ?? [];
  const ready = checked.size >= checklist.length;
  const t = startedAt && block ? missionClock(startedAt, block.minutes, now) : null;

  // The wall clock drives the timer; the screen stays on while it runs.
  useEffect(() => {
    if (!startedAt) return;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    const tick = setInterval(() => setNow(Date.now()), 500);
    return () => {
      clearInterval(tick);
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [startedAt]);

  // Time is up: one cue, then the outcome sheet.
  useEffect(() => {
    if (!t?.over || announced.current) return;
    announced.current = true;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    voice.say('Bloco concluído.');
    setEnding(true);
  }, [t?.over, voice]);

  // Back does not leave a running block by accident: it asks how it went.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (startedAt) setEnding(true);
      else router.back();
      return true;
    });
    return () => sub.remove();
  }, [startedAt, router]);

  if (!block || !day || !athleteId) {
    return (
      <SafeAreaView style={styles.root}>
        <View style={styles.center}>
          <T variant="title">Bloco não encontrado</T>
          <T variant="hint">Ele pode ter sido movido ou excluído.</T>
          <Button label="Voltar" onPress={() => { setActiveMission(null); router.replace('/today'); }} />
        </View>
      </SafeAreaView>
    );
  }

  async function start() {
    if (!block || !day || !athleteId) return;
    const at = new Date();
    const iso = at.toISOString();
    setActiveMission({ blockId: block.id, day: block.day, startedAt: iso, minutes: block.minutes });
    setStartedAt(iso);
    setNow(at.getTime());
    voice.say(`Missão: ${block.title}. ${block.minutes} minutos.`);
    setDay(await saveBlock(athleteId, day, { ...block, started_at: iso }));
    scheduleMissionEnd(block.id, block.title, new Date(at.getTime() + block.minutes * 60_000)).catch(() => {});
  }

  async function finish(o: Outcome) {
    if (!block || !day || !athleteId) return;
    const next: CommandBlock = {
      ...block,
      status: o.status,
      done_minutes: o.status === 'partial' ? o.doneMinutes : null,
      miss_reason: o.status === 'partial' || o.status === 'skipped' ? o.reason : null,
      started_at: o.status === 'planned' ? null : startedAt,
      finished_at: o.status === 'planned' ? null : new Date().toISOString(),
    };
    await saveBlock(athleteId, day, next);
    setActiveMission(null);
    cancelMissionEnd();
    router.replace('/today');
  }

  function followRule(r: Rule) {
    if (!athleteId) return;
    recordRuleUse(athleteId, r.id, isoDay());
    setUsed((u) => new Set(u).add(r.id));
    Haptics.selectionAsync().catch(() => {});
  }

  const worked = startedAt ? workedMinutes(startedAt, now, block.minutes) : 0;

  return (
    <SafeAreaView style={styles.root}>
      {!startedAt ? (
        <ScrollView contentContainerStyle={styles.content}>
          <T variant="label">Modo Missão · {KIND_LABEL[block.kind]} · {duration(block.minutes)}</T>
          <T variant="display">{block.title}</T>
          {checklist.length > 0 ? (
            <Panel>
              <T variant="title">Antes de começar</T>
              <T variant="hint">Dez segundos para preparar o ambiente.</T>
              {checklist.map((item, i) => (
                <Checkbox key={item} checked={checked.has(i)} accessibilityLabel={item}
                  onChange={(v) => setChecked((c) => { const n = new Set(c); if (v) n.add(i); else n.delete(i); return n; })}>
                  <T style={{ flex: 1 }}>{item}</T>
                </Checkbox>
              ))}
            </Panel>
          ) : null}
          <Button icon="play" label={ready ? 'Começar' : `Confira o ambiente (${checked.size}/${checklist.length})`}
            disabled={!ready} onPress={start} />
          <Button tone="ghost" label="Voltar ao dia" onPress={() => router.back()} />
        </ScrollView>
      ) : (
        <View style={styles.running}>
          <View style={{ gap: space.xs }}>
            <T variant="label">Modo Missão · {KIND_LABEL[block.kind]}</T>
            <ProgressBar value={t?.progress ?? 0} />
          </View>
          <View style={styles.center}>
            <T variant="display" style={{ textAlign: 'center' }}>{block.title}</T>
            <T variant="hero" style={styles.timer} accessibilityRole="text">{clock(t?.left ?? 0)}</T>
            <T variant="hint">{t?.over ? 'Tempo encerrado' : `de ${duration(block.minutes)}`}</T>
          </View>
          <View style={{ gap: space.sm }}>
            {day.rules.length > 0 && (
              <Button tone="secondary" label="Se bater a vontade de parar…" onPress={() => setRulesOpen(true)} />
            )}
            <Button tone="ghost" label="Encerrar o bloco" onPress={() => setEnding(true)} />
          </View>
        </View>
      )}

      <Sheet visible={rulesOpen} title="Se X, então Y" onClose={() => setRulesOpen(false)}>
        {day.rules.map((r) => (
          <Panel key={r.id}>
            <T>{r.trigger}</T>
            <T variant="title" color={colors.accent}>→ {r.action}</T>
            <Button tone="secondary" icon="check" label={used.has(r.id) ? 'Registrado' : 'Vou seguir esta regra'}
              disabled={used.has(r.id)} onPress={() => followRule(r)} />
          </Panel>
        ))}
      </Sheet>

      {ending && (
        <BlockActions
          block={{ ...block, done_minutes: worked > 0 && worked < block.minutes ? worked : null }}
          time={null}
          onClose={() => setEnding(false)}
          onStart={() => setEnding(false)}
          onOutcome={finish}
          onEdit={() => setEnding(false)}
          onTomorrow={() => setEnding(false)}
          onDelete={() => setEnding(false)}
          ending
        />
      )}
    </SafeAreaView>
  );
}

/** The block among the cached days (today first): the mission must open offline. */
function findBlock(id: string): { day: CommandDay } | null {
  const mission = activeMission();
  const candidates = [isoDay(), mission?.blockId === id ? mission.day : null].filter(Boolean) as string[];
  for (const d of candidates) {
    const day = cachedDay(d);
    if (day?.blocks.some((b) => b.id === id)) return { day };
  }
  return { day: cachedDay(isoDay()) ?? emptyDay(isoDay()) };
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, gap: space.xl, paddingTop: space.xxl },
  running: { flex: 1, padding: space.lg, gap: space.xl },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.lg },
  timer: { fontSize: 88, lineHeight: 96 },
}));
