import { randomUUID } from 'expo-crypto';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api } from '../../api/client';
import type { Athlete, CommandBlock, CommandDay, NutritionDay, Routine, Session } from '../../api/types';
import { BlockActions, type Outcome } from '../../components/BlockActions';
import { BlockForm, type BlockDraft } from '../../components/BlockForm';
import { Icon } from '../../components/Icon';
import { Badge, Button, ListRow, Panel, ProgressBar, Row, ScreenHeader, Section, Skeleton, T } from '../../components/ui';
import { cachedDay, emptyDay, loadDay, removeBlock, saveBlock } from '../../command';
import { addDays, dayFrame, longDate } from '../../engine/day';
import { duration, KIND_LABEL, STATUS_LABEL } from '../../engine/labels';
import { clockOf, currentOrNext, planDay, type DayPlan, type TimelineItem } from '../../engine/plan';
import { routineSummary } from '../../engine/routine';
import { useNow } from '../../hooks/useNow';
import { useToday } from '../../hooks/useToday';
import { openKinetic } from '../../kinetic';
import { reconcileRoutineReminders } from '../../notifications';
import {
  activeMission,
  cachedRoutine,
  cachedSession,
  pendingRoutineChecks,
  storeAthlete,
  storedAthlete,
  storeRoutine,
  storeSession,
} from '../../storage';
import { flushRoutine, withPendingChecks } from '../../sync';
import { colors, levelColor, radius, space, themed } from '../../theme';

const READINESS_LABEL = { green: 'Prontidão verde', amber: 'Prontidão amarela', red: 'Prontidão vermelha' } as const;
const MIN_FREE_SHOWN = 15; // shorter gaps are not worth a row

// Hoje is the briefing: last night's priorities, what to do now, the day as blocks (Kinetic's frame,
// the week's fixed blocks, then the day's blocks fitted into what is left), and what did not fit.
export default function Today() {
  const router = useRouter();
  const day = useToday();
  const now = useNow();
  const [athlete, setAthlete] = useState<Athlete | null>(storedAthlete);
  const [routine, setRoutine] = useState<Routine | null>(() => cachedRoutine(day));
  const [session, setSession] = useState<Session | null>(() => cachedSession(day));
  const [cmd, setCmd] = useState<CommandDay | null>(() => cachedDay(day));
  const [food, setFood] = useState<NutritionDay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [formKey, setFormKey] = useState(0); // a fresh form each time it opens
  const [editing, setEditing] = useState<CommandBlock | null>(null);
  const [selected, setSelected] = useState<CommandBlock | null>(null);

  const load = useCallback(async () => {
    const id = storedAthlete()?.id;
    if (!id) return;
    const command = loadDay(id, day).then((r) => setCmd(r.data));
    api.nutrition(id, day).then(setFood).catch(() => {}); // a status line only: no cache, no error
    try {
      if (pendingRoutineChecks().length) await flushRoutine(id);
      const [a, fresh, s] = await Promise.all([api.athlete(id), api.routine(id, day), api.session(id, day)]);
      const r = withPendingChecks(fresh); // ticks made offline and not uploaded yet
      storeAthlete(a);
      storeRoutine(r);
      storeSession(day, s);
      setAthlete(a);
      setRoutine(r);
      setSession(s);
      setError(null);
      reconcileRoutineReminders(r.wake_time, r.screens_off, r.bedtime);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha de conexão');
    }
    await command;
  }, [day]);

  useFocusEffect(useCallback(() => {
    setRoutine(cachedRoutine(day));
    setSession(cachedSession(day));
    setCmd(cachedDay(day));
    load();
  }, [day, load]));

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  // Kinetic's frame of the day: wake, Early Bird, training, screens off, sleep.
  const frame = useMemo(() => {
    if (!routine || !athlete) return null;
    return dayFrame({
      wakeTime: routine.wake_time, bedtime: routine.bedtime, screensOff: routine.screens_off,
      earlyBird: athlete.early_bird_enabled,
      training: session ? { isTrainingDay: session.is_training_day, time: athlete.training_time,
        minutes: session.target_duration_minutes, name: session.day_name } : null,
    });
  }, [routine, athlete, session]);

  const planOf = useCallback((blocks: CommandBlock[]): DayPlan | null => {
    if (!frame || !routine) return null;
    return planDay({ frame: frame.blocks, wakeTime: routine.wake_time, screensOff: routine.screens_off,
      fixed: cmd?.fixed ?? [], blocks });
  }, [frame, routine, cmd?.fixed]);

  const plan = useMemo(() => planOf(cmd?.blocks ?? []), [planOf, cmd?.blocks]);
  const warnings = frame?.warnings ?? [];

  const nowOffset = plan ? ((now.getHours() * 60 + now.getMinutes() - plan.wake + 1440) % 1440) : 0;
  const focus = plan ? currentOrNext(plan, nowOffset) : null;
  const timeOf = (id: string) => {
    const t = plan?.timeline.find((x) => x.id === id);
    return t && plan && t.end != null ? `${clockOf(t.start, plan.wake)}–${clockOf(t.end, plan.wake)}` : null;
  };

  // --- changes -----------------------------------------------------------------------

  const athleteId = athlete?.id;
  async function apply(change: (d: CommandDay) => Promise<CommandDay>) {
    if (!athleteId) return;
    setCmd(await change(cmd ?? emptyDay(day)));
  }

  function openForm(b: CommandBlock | null) {
    setEditing(b);
    setFormKey((k) => k + 1);
    setAdding(true);
  }

  /** Why a draft would not fit today, or null when it does (tested against the plan without it). */
  function checkDraft(d: BlockDraft): string | null {
    const others = (cmd?.blocks ?? []).filter((b) => b.id !== editing?.id);
    const trial: CommandBlock = { ...blank(day, Number.MAX_SAFE_INTEGER), ...d, id: 'trial' };
    const p = planOf([...others, trial]);
    return p?.unplaced.find((u) => u.block.id === 'trial')?.reason ?? null;
  }

  function saveDraft(d: BlockDraft, targetDay = day) {
    if (!athleteId) return;
    const position = editing ? editing.position : Math.max(-1, ...(cmd?.blocks ?? []).map((b) => b.position)) + 1;
    const block: CommandBlock = { ...(editing ?? blank(targetDay, position)), ...d, day: targetDay };
    if (targetDay !== day && editing) block.position = 0;
    apply((c) => saveBlock(athleteId, c, block));
    setAdding(false);
    setEditing(null);
  }

  function outcome(b: CommandBlock, o: Outcome) {
    if (!athleteId) return;
    const next: CommandBlock = {
      ...b,
      status: o.status,
      done_minutes: o.status === 'partial' ? o.doneMinutes : null,
      miss_reason: o.status === 'partial' || o.status === 'skipped' ? o.reason : null,
      finished_at: o.status === 'planned' ? null : b.finished_at ?? new Date().toISOString(),
    };
    apply((c) => saveBlock(athleteId, c, next));
    setSelected(null);
  }

  function toTomorrow(b: CommandBlock) {
    if (!athleteId) return;
    const moved: CommandBlock = { ...b, day: addDays(day, 1), start: null, status: 'planned', done_minutes: null,
      miss_reason: null, started_at: null, finished_at: null, position: 0 };
    apply((c) => saveBlock(athleteId, c, moved));
    setSelected(null);
  }

  // --- render --------------------------------------------------------------------------

  const priorities = cmd?.priorities ?? [];
  const mission = activeMission();
  const readiness = session?.readiness;
  const trained = routine?.items.some((i) => i.id === 'training' && i.done) ?? false;
  const progress = cmd && cmd.planned_minutes > 0 ? cmd.done_minutes / cmd.planned_minutes : 0;

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} />}>
        <ScreenHeader overline={longDate(day)} title="Hoje"
          right={plan ? <Badge label={`Livre ${duration(plan.freeMinutes)}`} /> : undefined} />

        {error && (
          <Panel accent={colors.warning}>
            <T color={colors.warning}>Sem conexão com o Kinetic: mostrando a última versão salva.</T>
          </Panel>
        )}

        {priorities.length > 0 && (
          <Panel>
            <T variant="title">Prioridades de hoje</T>
            {priorities.map((p, i) => (
              <Row key={p} style={{ alignItems: 'flex-start' }}>
                <T variant="label" color={colors.accent}>{i + 1}.</T>
                <T style={{ flex: 1 }}>{p}</T>
              </Row>
            ))}
          </Panel>
        )}

        {plan && cmd && !cmd.debrief && nowOffset >= plan.dayEnd - 30 && (
          <Panel accent={colors.accent}>
            <T variant="title">Hora de fechar o dia</T>
            <T variant="hint">Cinco minutos: o que foi feito, o motivo do resto e as 3 prioridades de amanhã.</T>
            <Button label="Fechar o dia" onPress={() => router.navigate('/night')} />
          </Panel>
        )}

        {!plan && (
          <View style={{ gap: space.md }}>
            <Skeleton height={96} />
            <Skeleton height={260} />
          </View>
        )}

        {plan && (
          <>
            {mission && mission.day === day ? (
              <Panel accent={colors.accent}>
                <T variant="label">Modo Missão em andamento</T>
                <T variant="title">{cmd?.blocks.find((b) => b.id === mission.blockId)?.title ?? 'Bloco'}</T>
                <Button icon="play" label="Voltar à missão" onPress={() => router.push(`/mission/${mission.blockId}`)} />
              </Panel>
            ) : focus ? (
              <Panel accent={focus.running ? colors.accent : undefined}>
                <T variant="label">{focus.running ? 'Agora' : `Próximo · ${clockOf(focus.item.start, plan.wake)}`}</T>
                <T variant="title">{focus.item.title}</T>
                <T variant="hint">
                  {KIND_LABEL[focus.item.block.kind]} · {duration(focus.item.block.minutes)} · até {clockOf(focus.item.end, plan.wake)}
                </T>
                <Button icon="play" label="Iniciar o Modo Missão" onPress={() => router.push(`/mission/${focus.item.id}`)} />
              </Panel>
            ) : (cmd?.blocks.length ?? 0) > 0 ? (
              <Panel><T variant="hint">Nenhum bloco planejado pela frente hoje.</T></Panel>
            ) : null}

            <Panel>
              <Row style={{ justifyContent: 'space-between' }}>
                <T variant="title">Kinetic</T>
                {readiness && <T variant="label" color={levelColor[readiness.level]}>{READINESS_LABEL[readiness.level]}</T>}
              </Row>
              <T variant="hint">
                {session?.is_training_day
                  ? `Dia de treino: ${session.day_name} · cerca de ${session.target_duration_minutes} min`
                  : 'Dia de descanso'}
              </T>
              {session?.is_training_day && (
                trained
                  ? <T variant="label" color={colors.success}>Treino registrado hoje</T>
                  : <Button tone="secondary" icon="dumbbell" label="Abrir o treino no Kinetic" onPress={() => openKinetic('today')} />
              )}
              {food && (
                <ListRow title={`Proteína ${Math.round(food.consumed.protein_g)} de ${Math.round(food.target.protein_g)} g`}
                  caption={`${Math.round(food.consumed.kcal).toLocaleString('pt-BR')} de ${Math.round(food.target.kcal).toLocaleString('pt-BR')} kcal · registrar no Kinetic`}
                  onPress={() => openKinetic('nutrition')} />
              )}
            </Panel>

            {routine && <RoutineCard routine={routine} onPress={() => router.navigate('/routine')} />}

            <Section title="Plano do dia"
              right={cmd && cmd.planned_minutes > 0
                ? <T variant="label">{duration(cmd.done_minutes)} de {duration(cmd.planned_minutes)}</T> : undefined}>
              {cmd && cmd.planned_minutes > 0 && <ProgressBar value={progress} />}
              {warnings.map((w) => (
                <Panel key={w} accent={colors.warning}><T color={colors.warning}>{w}</T></Panel>
              ))}
              <Panel style={{ gap: 0, paddingVertical: space.xs }}>
                {rows(plan).map((r, i, all) => (
                  <TimelineRow key={r.key} row={r} wake={plan.wake} nowOffset={nowOffset} last={i === all.length - 1}
                    onPress={r.item?.type === 'block' ? () => setSelected((r.item as { block: CommandBlock }).block) : undefined} />
                ))}
              </Panel>
              <Button icon="plus" label="Novo bloco" onPress={() => openForm(null)} />
              <T variant="hint">
                Os blocos entram nas janelas livres, por ordem de prioridade. Aulas e compromissos que se repetem
                ficam em Ajustes › Blocos fixos.
              </T>
            </Section>

            {plan.unplaced.length > 0 && (
              <Section title="Não cabe hoje">
                {plan.unplaced.map((u) => (
                  <Panel key={u.block.id} accent={colors.warning}>
                    <T>{u.block.title} · {duration(u.block.minutes)}</T>
                    <T variant="hint" color={colors.warning}>{u.reason}</T>
                    <Row style={{ gap: space.sm }}>
                      <Button style={{ flex: 1 }} tone="secondary" label="Para amanhã" onPress={() => toTomorrow(u.block)} />
                      <Button style={{ flex: 1 }} tone="ghost" label="Editar"
                        onPress={() => openForm(u.block)} />
                      <Button style={{ flex: 1 }} tone="ghost" label="Excluir"
                        onPress={() => { if (athleteId) apply((c) => removeBlock(athleteId, c, u.block.id)); }} />
                    </Row>
                  </Panel>
                ))}
              </Section>
            )}
          </>
        )}
      </ScrollView>

      <BlockForm
        key={formKey}
        visible={adding}
        editing={editing}
        onClose={() => { setAdding(false); setEditing(null); }}
        onSave={(d) => saveDraft(d)}
        onTomorrow={(d) => saveDraft({ ...d, start: null }, addDays(day, 1))}
        check={checkDraft}
      />
      <BlockActions
        key={selected?.id ?? 'none'}
        block={selected}
        time={selected ? timeOf(selected.id) : null}
        onClose={() => setSelected(null)}
        onStart={() => { const id = selected?.id; setSelected(null); if (id) router.push(`/mission/${id}`); }}
        onOutcome={(o) => selected && outcome(selected, o)}
        onEdit={() => { const b = selected; setSelected(null); openForm(b); }}
        onTomorrow={() => selected && toTomorrow(selected)}
        onDelete={() => { const id = selected?.id; setSelected(null); if (id && athleteId) apply((c) => removeBlock(athleteId, c, id)); }}
      />
    </SafeAreaView>
  );
}

function blank(day: string, position: number): CommandBlock {
  return { id: randomUUID(), day, title: '', kind: 'study', minutes: 50, start: null, position, status: 'planned',
    done_minutes: null, miss_reason: null, started_at: null, finished_at: null };
}

type Row_ = { key: string; start: number; end: number | null; item?: TimelineItem; free?: boolean };

/** The timeline plus the free gaps worth showing, in clock order. */
function rows(plan: DayPlan): Row_[] {
  const out: Row_[] = plan.timeline.map((t) => ({ key: t.id, start: t.start, end: t.end, item: t }));
  for (const w of plan.free) {
    if (w.end - w.start >= MIN_FREE_SHOWN) out.push({ key: `free-${w.start}`, start: w.start, end: w.end, free: true });
  }
  return out.sort((a, b) => a.start - b.start || (a.free ? 1 : -1));
}

function TimelineRow({ row, wake, nowOffset, last, onPress }: {
  row: Row_; wake: number; nowOffset: number; last: boolean; onPress?: () => void;
}) {
  const start = clockOf(row.start, wake);
  const end = row.end != null ? clockOf(row.end, wake) : null;
  const item = row.item;
  const block = item?.type === 'block' ? item.block : null;
  const past = row.end != null ? row.end <= nowOffset : row.start < nowOffset;
  const late = block?.status === 'planned' && past;
  const color = block?.status === 'done' ? colors.success
    : block?.status === 'skipped' || block?.status === 'partial' || late ? colors.warning : undefined;

  const body = (
    <View style={[styles.row, !last && styles.divider]}>
      <T variant="metric" style={styles.time} color={row.free || past ? colors.textFaint : undefined}>{start}</T>
      <View style={[styles.bar, block ? { backgroundColor: color ?? colors.accent }
        : item?.type === 'fixed' ? { backgroundColor: colors.textMuted } : null]} />
      <View style={{ flex: 1, gap: 2 }}>
        {row.free ? (
          <T variant="label">Livre até {end} · {duration((row.end ?? 0) - row.start)}</T>
        ) : (
          <>
            <T color={past && !block ? colors.textMuted : undefined}>{item?.title}</T>
            <T variant="label">
              {[end && `até ${end}`, item?.type === 'frame' ? item.note : null, item?.type === 'fixed' ? 'Bloco fixo' : null,
                block ? KIND_LABEL[block.kind] : null, block && block.status !== 'planned' ? STATUS_LABEL[block.status] : null,
                late ? 'Atrasado' : null].filter(Boolean).join(' · ')}
            </T>
          </>
        )}
      </View>
      {block && <Icon name="chevron-right" size={18} color={colors.textFaint} />}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      accessibilityLabel={`${item?.title}, ${start}${end ? ` até ${end}` : ''}${block ? `, ${STATUS_LABEL[block.status]}` : ''}`}>
      {body}
    </Pressable>
  );
}

function RoutineCard({ routine, onPress }: { routine: Routine; onPress: () => void }) {
  const next = routine.items.find((i) => !i.done);
  return (
    <Panel>
      <ListRow title={`Rotina · ${routine.done} de ${routine.total}`}
        caption={routine.complete ? routineSummary(routine).headline : next ? `Próximo: ${next.title}` : routineSummary(routine).headline}
        onPress={onPress} />
      <ProgressBar value={routine.total ? routine.done / routine.total : 0}
        color={routine.complete ? colors.success : colors.accent} />
    </Panel>
  );
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, gap: space.xl, paddingBottom: space.xxl * 3 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, minHeight: 52 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  time: { width: 56, fontSize: 16 },
  bar: { width: 4, alignSelf: 'stretch', borderRadius: radius.pill, backgroundColor: 'transparent' },
}));
