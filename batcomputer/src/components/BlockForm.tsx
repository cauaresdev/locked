import { useState } from 'react';
import { View } from 'react-native';

import type { BlockKind, CommandBlock } from '../api/types';
import { parseTime } from '../engine/day';
import { DURATIONS, duration, KIND_LABEL, KINDS } from '../engine/labels';
import { colors, space } from '../theme';
import { Sheet } from './Sheet';
import { Button, Chip, Field, Row, T } from './ui';

export type BlockDraft = { title: string; kind: BlockKind; minutes: number; start: string | null };

/**
 * Add or edit a variable block. `check` says whether the draft fits today's free time; a block that
 * does not fit is not saved for today (it can go to tomorrow instead).
 */
export function BlockForm({ visible, editing, onClose, onSave, onTomorrow, check }: {
  visible: boolean;
  editing: CommandBlock | null;
  onClose: () => void;
  onSave: (d: BlockDraft) => void;
  onTomorrow: (d: BlockDraft) => void;
  check: (d: BlockDraft) => string | null; // null = fits
}) {
  // The parent remounts the form (a new key) each time it opens, so the state starts from `editing`.
  const [title, setTitle] = useState(editing?.title ?? '');
  const [kind, setKind] = useState<BlockKind>(editing?.kind ?? 'study');
  const [minutes, setMinutes] = useState(editing?.minutes ?? 50);
  const [custom, setCustom] = useState(editing && !DURATIONS.includes(editing.minutes) ? String(editing.minutes) : '');
  const [start, setStart] = useState(editing?.start ?? '');

  const customMin = custom ? Number.parseInt(custom, 10) : null;
  const mins = customMin ?? minutes;
  const pinned = start.trim() ? parseTime(start) : null;
  const badStart = !!start.trim() && !pinned;
  const valid = title.trim().length > 0 && Number.isFinite(mins) && mins >= 5 && mins <= 600 && !badStart;
  const draft: BlockDraft = { title: title.trim(), kind, minutes: mins, start: pinned };
  const problem = valid ? check(draft) : null;

  return (
    <Sheet visible={visible} title={editing ? 'Editar bloco' : 'Novo bloco'} onClose={onClose}>
      <Field label="O que vai fazer" value={title} onChangeText={setTitle} maxLength={80} placeholder="Ex.: 30 questões de matemática" />
      <View style={{ gap: space.sm }}>
        <T variant="label">Tipo</T>
        <Row style={{ flexWrap: 'wrap', gap: space.sm }}>
          {KINDS.map((k) => <Chip key={k} label={KIND_LABEL[k]} selected={kind === k} onPress={() => setKind(k)} />)}
        </Row>
      </View>
      <View style={{ gap: space.sm }}>
        <T variant="label">Duração</T>
        <Row style={{ flexWrap: 'wrap', gap: space.sm }}>
          {DURATIONS.map((m) => (
            <Chip key={m} label={duration(m)} selected={!custom && minutes === m} onPress={() => { setCustom(''); setMinutes(m); }} />
          ))}
        </Row>
        <Field label="Outra duração (min)" value={custom} onChangeText={(v) => setCustom(v.replace(/\D/g, ''))}
          keyboardType="number-pad" maxLength={3} />
      </View>
      <View style={{ gap: space.sm }}>
        <Field label="Horário fixo (opcional, HH:MM)" value={start} onChangeText={setStart} placeholder="Sem horário: o app encaixa"
          keyboardType="numbers-and-punctuation" maxLength={5} />
        {badStart && <T variant="hint" color={colors.warning}>Use o formato 14:30.</T>}
      </View>
      {problem && (
        <View style={{ gap: space.sm }}>
          <T color={colors.warning}>{problem}</T>
          <T variant="hint">Se não cabe no horário, não entra no plano de hoje. Diminua a duração ou deixe para amanhã.</T>
          <Button tone="secondary" label="Planejar para amanhã" onPress={() => onTomorrow(draft)} />
        </View>
      )}
      <Button label={editing ? 'Salvar' : 'Adicionar ao dia'} disabled={!valid || !!problem} onPress={() => onSave(draft)} />
    </Sheet>
  );
}
