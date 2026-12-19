import { useState } from 'react';
import { View } from 'react-native';

import type { CommandBlock } from '../api/types';
import { duration, KIND_LABEL, MISS_REASONS, STATUS_LABEL } from '../engine/labels';
import { colors, space } from '../theme';
import { Sheet } from './Sheet';
import { Button, Chip, Field, Row, T } from './ui';

export type Outcome =
  | { status: 'done' }
  | { status: 'partial'; doneMinutes: number; reason: string }
  | { status: 'skipped'; reason: string }
  | { status: 'planned' };

/** What to do with a block: start it, record how it went (with an objective reason), edit or move it. */
export function BlockActions({ block, time, onClose, onStart, onOutcome, onEdit, onTomorrow, onDelete, ending = false }: {
  block: CommandBlock | null;
  time: string | null; // "14:00–14:50" when placed
  onClose: () => void;
  onStart: () => void;
  onOutcome: (o: Outcome) => void;
  onEdit: () => void;
  onTomorrow: () => void;
  onDelete: () => void;
  ending?: boolean; // closing a Modo Missão block: only how it went, and "keep going"
}) {
  // Remounted per block (key), so the state starts from it.
  const [mode, setMode] = useState<'menu' | 'partial' | 'skipped'>('menu');
  const [reason, setReason] = useState(block?.miss_reason ?? '');
  const [done, setDone] = useState(block?.done_minutes != null ? String(block.done_minutes) : '');

  if (!block) return null;
  const doneMin = Number.parseInt(done, 10);
  const partialOk = Number.isFinite(doneMin) && doneMin > 0 && doneMin < block.minutes && reason.trim().length > 0;

  return (
    <Sheet visible={!!block} title={ending ? 'Como foi?' : block.title} onClose={onClose}>
      <T variant="hint">
        {[KIND_LABEL[block.kind], duration(block.minutes), time, STATUS_LABEL[block.status]].filter(Boolean).join(' · ')}
        {block.miss_reason ? ` · ${block.miss_reason}` : ''}
      </T>

      {mode === 'menu' && ending && (
        <View style={{ gap: space.sm }}>
          <Button icon="check" label="Feito" onPress={() => onOutcome({ status: 'done' })} />
          <Button tone="secondary" label="Feito em parte" onPress={() => setMode('partial')} />
          <Button tone="secondary" label="Não fiz" onPress={() => setMode('skipped')} />
          <Button tone="ghost" label="Continuar o bloco" onPress={onClose} />
        </View>
      )}

      {mode === 'menu' && !ending && (
        <View style={{ gap: space.sm }}>
          {block.status === 'planned' && <Button icon="play" label="Iniciar o Modo Missão" onPress={onStart} />}
          {block.status !== 'done' && <Button tone="secondary" icon="check" label="Feito" onPress={() => onOutcome({ status: 'done' })} />}
          <Button tone="secondary" label="Feito em parte" onPress={() => setMode('partial')} />
          <Button tone="secondary" label="Não fiz" onPress={() => setMode('skipped')} />
          {block.status !== 'planned' && (
            <Button tone="ghost" label="Voltar para planejado" onPress={() => onOutcome({ status: 'planned' })} />
          )}
          <Row style={{ gap: space.sm }}>
            <Button style={{ flex: 1 }} tone="ghost" label="Editar" onPress={onEdit} />
            <Button style={{ flex: 1 }} tone="ghost" label="Para amanhã" onPress={onTomorrow} />
          </Row>
          <Button tone="danger" label="Excluir bloco" onPress={onDelete} />
        </View>
      )}

      {mode !== 'menu' && (
        <View style={{ gap: space.md }}>
          {mode === 'partial' && (
            <Field label={`Minutos feitos (de ${block.minutes})`} value={done} onChangeText={(v) => setDone(v.replace(/\D/g, ''))}
              keyboardType="number-pad" maxLength={3} />
          )}
          <T variant="label">Motivo objetivo</T>
          <Row style={{ flexWrap: 'wrap', gap: space.sm }}>
            {MISS_REASONS.map((r) => <Chip key={r} label={r} selected={reason === r} onPress={() => setReason(r)} />)}
          </Row>
          <Field label="Ou escreva o motivo" value={MISS_REASONS.includes(reason) ? '' : reason} onChangeText={setReason}
            maxLength={200} />
          {mode === 'partial' && done !== '' && !(doneMin > 0 && doneMin < block.minutes) && (
            <T variant="hint" color={colors.warning}>Entre 1 e {block.minutes - 1} minutos. Se fez tudo, marque como feito.</T>
          )}
          <Button
            label="Registrar"
            disabled={mode === 'partial' ? !partialOk : reason.trim().length === 0}
            onPress={() => onOutcome(mode === 'partial'
              ? { status: 'partial', doneMinutes: doneMin, reason: reason.trim() }
              : { status: 'skipped', reason: reason.trim() })}
          />
          <Button tone="ghost" label="Voltar" onPress={() => setMode('menu')} />
        </View>
      )}
    </Sheet>
  );
}
