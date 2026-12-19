import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { api } from '../../api/client';
import type { CommandBlock, CommandDay, CommandHistory, Debrief } from '../../api/types';
import { BlockActions, type Outcome } from '../../components/BlockActions';
import { Badge, Button, Field, ListRow, Panel, ProgressBar, Row, ScreenHeader, Section, T } from '../../components/ui';
import { cachedDay, emptyDay, loadDay, outbox, saveBlock, saveDebrief } from '../../command';
import { longDate } from '../../engine/day';
import { completionPct, debriefDay, pending, reasonsOf } from '../../engine/debrief';
import { duration, STATUS_LABEL } from '../../engine/labels';
import { useNow } from '../../hooks/useNow';
import { useToday } from '../../hooks/useToday';
import { debriefTime, setDailyReminder } from '../../notifications';
import { cachedRoutine, debriefReminderEnabled, storedAthlete } from '../../storage';
import { colors, radius, space, themed } from '../../theme';

const WEEKDAY = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

// Noite: the 5-minute debrief. Planned vs. done, an objective reason for what was missed, and the
// three priorities of tomorrow locked in, which open the next day's Hoje.
export default function Night() {
  const today = useToday();
  const now = useNow(60_000);
  const [athlete] = useState(storedAthlete);
  const athleteId = athlete?.id;
  const routine = cachedRoutine(today);
  const day = debriefDay(today, now, routine?.wake_time ?? athlete?.wake_time ?? '06:00');

  const [cmd, setCmd] = useState<CommandDay>(() => cachedDay(day) ?? emptyDay(day));
  const [history, setHistory] = useState<CommandHistory | null>(null);
  const [selected, setSelected] = useState<CommandBlock | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [reminder, setReminder] = useState(debriefReminderEnabled);

  const load = useCallback(async () => {
    if (!athleteId) return;
    const { data } = await loadDay(athleteId, day);
    setCmd(data);
    api.history(athleteId, day, 14).then(setHistory).catch(() => {});
  }, [athleteId, day]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function outcome(b: CommandBlock, o: Outcome) {
    if (!athleteId) return;
    setSelected(null);
    setCmd(await saveBlock(athleteId, cmd, {
      ...b, status: o.status,
      done_minutes: o.status === 'partial' ? o.doneMinutes : null,
      miss_reason: o.status === 'partial' || o.status === 'skipped' ? o.reason : null,
      finished_at: o.status === 'planned' ? null : b.finished_at ?? new Date().toISOString(),
    }));
  }

  async function close(body: { note: string | null; priorities: string[] }) {
    if (!athleteId) return;
    const sent = await saveDebrief(athleteId, day, body);
    setMessage(sent ? null : 'Sem conexão: o fechamento fica salvo no aparelho e sobe quando a internet voltar.');
    if (sent) load();
  }

  async function toggleReminder() {
    const r = cachedRoutine(today);
    if (!r) {
      setMessage('Abra o Hoje com internet uma vez para o app saber seus horários.');
      return;
    }
    const ok = await setDailyReminder('debrief', !reminder,
      { wake: r.wake_time, screensOff: r.screens_off, bedtime: r.bedtime });
    if (!ok) setMessage('Permissão de notificação negada.');
    else setReminder(!reminder);
  }

  const open = pending(cmd);
  const reasons = reasonsOf(cmd);
  const pct = completionPct(cmd.planned_minutes, cmd.done_minutes);
  const followed = cmd.rules.filter((r) => r.last_used_on === day);
  const queued = outbox().some((q) => q.path.endsWith(`/command/${day}/debrief`));
  const closed = !!cmd.debrief || queued;
  const remind = routine ? debriefTime(routine.screens_off) : null;

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accent}
          onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <ScreenHeader overline={longDate(day)} title="Fechar o dia"
          right={closed ? <Badge label="Fechado" color={colors.success} /> : undefined} />

        {message && <Panel accent={colors.warning}><T color={colors.warning}>{message}</T></Panel>}

        <Panel>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
            <View>
              <T variant="hero">{pct == null ? '—' : `${pct}%`}</T>
              <T variant="label">do planejado foi feito</T>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <T variant="title">{duration(cmd.done_minutes)}</T>
              <T variant="label">de {duration(cmd.planned_minutes)}</T>
            </View>
          </Row>
          {pct != null && <ProgressBar value={pct / 100} color={pct >= 80 ? colors.success : colors.accent} />}
          {routine && <T variant="hint">Rotina: {routine.done} de {routine.total} hábitos.</T>}
          {pct == null && <T variant="hint">Nenhum bloco planejado neste dia.</T>}
        </Panel>

        {open.length > 0 && (
          <Section title="Sem registro">
            <T variant="hint">Diga como foi cada um antes de fechar: é isso que mede o dia de verdade.</T>
            <Panel style={{ gap: 0 }}>
              {open.map((b) => (
                <ListRow key={b.id} title={b.title} caption={`${duration(b.minutes)} · ${STATUS_LABEL[b.status]}`}
                  onPress={() => setSelected(b)} />
              ))}
            </Panel>
          </Section>
        )}

        {(reasons.length > 0 || followed.length > 0) && (
          <Section title="O que pesou">
            {reasons.map((r) => (
              <Row key={r.reason} style={{ justifyContent: 'space-between' }}>
                <T>{r.reason}</T>
                <T variant="label">{r.count} {r.count === 1 ? 'bloco' : 'blocos'}</T>
              </Row>
            ))}
            {followed.map((r) => (
              <T key={r.id} variant="hint" color={colors.success}>Regra seguida: {r.trigger} → {r.action}</T>
            ))}
          </Section>
        )}

        <Section title="Amanhã">
          <TomorrowForm key={cmd.debrief?.closed_at ?? (queued ? 'queued' : 'open')} debrief={cmd.debrief}
            closed={closed} onClose={close} />
        </Section>

        {history && (
          <Section title="Últimos 14 dias">
            <Panel>
              <Row style={styles.chart}>
                {history.days.map((d) => {
                  const p = completionPct(d.planned_minutes, d.done_minutes);
                  const date = new Date(`${d.day}T12:00:00`);
                  return (
                    <View key={d.day} style={styles.barCol}
                      accessible accessibilityLabel={`${d.day}: ${p == null ? 'sem plano' : `${p}%`}${d.closed ? ', fechado' : ''}`}>
                      <View style={styles.track}>
                        <View style={[styles.fill, { height: `${p ?? 0}%`,
                          backgroundColor: p != null && p >= 80 ? colors.success : colors.accent }]} />
                      </View>
                      <T variant="tag" color={d.closed ? colors.text : colors.textFaint}>{WEEKDAY[date.getDay()]}</T>
                    </View>
                  );
                })}
              </Row>
              <T variant="hint">Barra: quanto do planejado foi feito. Letra clara: dia fechado.</T>
              {history.reasons.length > 0 && (
                <T variant="hint">Motivos mais comuns: {history.reasons.map((r) => `${r.reason} (${r.count})`).join(', ')}.</T>
              )}
            </Panel>
          </Section>
        )}

        <Panel>
          <T variant="title">Lembrete</T>
          <T variant="hint">
            {remind ? `Todo dia às ${String(remind.hour).padStart(2, '0')}:${String(remind.minute).padStart(2, '0')}, ` : ''}
            pouco antes de desligar as telas.
          </T>
          <Button tone="secondary" icon="bell" label={reminder ? 'Desligar o lembrete' : 'Lembrar de fechar o dia'}
            onPress={toggleReminder} />
        </Panel>
      </ScrollView>

      <BlockActions
        key={selected?.id ?? 'none'}
        block={selected}
        time={null}
        onClose={() => setSelected(null)}
        onStart={() => setSelected(null)}
        onOutcome={(o) => selected && outcome(selected, o)}
        onEdit={() => setSelected(null)}
        onTomorrow={() => setSelected(null)}
        onDelete={() => setSelected(null)}
        ending
      />
    </SafeAreaView>
  );
}

/** Tomorrow's priorities and the note. Remounted when the saved debrief changes, so it starts from it. */
function TomorrowForm({ debrief, closed, onClose }: {
  debrief: Debrief | null; closed: boolean; onClose: (b: { note: string | null; priorities: string[] }) => void;
}) {
  const [priorities, setPriorities] = useState(() => [0, 1, 2].map((i) => debrief?.priorities[i] ?? ''));
  const [note, setNote] = useState(debrief?.note ?? '');
  const [editing, setEditing] = useState(!closed);

  if (!editing) {
    return (
      <Panel>
        {priorities.filter((p) => p.trim()).map((p, i) => (
          <Row key={i} style={{ alignItems: 'flex-start' }}>
            <T variant="label" color={colors.accent}>{i + 1}.</T>
            <T style={{ flex: 1 }}>{p}</T>
          </Row>
        ))}
        {note ? <T variant="hint">{note}</T> : null}
        <Button tone="ghost" label="Reabrir" onPress={() => setEditing(true)} />
      </Panel>
    );
  }
  return (
    <>
      {priorities.map((p, i) => (
        <Field key={i} label={`Prioridade ${i + 1}`} value={p} maxLength={120}
          onChangeText={(v) => setPriorities(priorities.map((x, j) => (j === i ? v : x)))} />
      ))}
      <Field label="Nota (opcional)" value={note} onChangeText={setNote} maxLength={500} multiline />
      <Button label="Fechar o dia e travar as prioridades" disabled={!priorities.some((p) => p.trim())}
        onPress={() => {
          setEditing(false);
          onClose({ note: note.trim() || null, priorities: priorities.map((p) => p.trim()).filter(Boolean) });
        }} />
      <T variant="hint">As prioridades abrem o Hoje de amanhã. Pelo menos uma; três no máximo.</T>
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, gap: space.xl, paddingBottom: space.xxl * 3 },
  chart: { alignItems: 'flex-end', justifyContent: 'space-between', gap: 2, height: 96 },
  barCol: { flex: 1, alignItems: 'center', gap: space.xs },
  track: { width: '70%', flex: 1, borderRadius: radius.sm, backgroundColor: colors.surfaceHigh, justifyContent: 'flex-end',
    overflow: 'hidden' },
  fill: { width: '100%', borderRadius: radius.sm },
}));
