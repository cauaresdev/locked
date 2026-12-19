import { randomUUID } from 'expo-crypto';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { api } from '../api/client';
import type { FixedBlock } from '../api/types';
import { EditorScreen } from '../components/EditorScreen';
import { Button, Chip, Field, Panel, Row, T } from '../components/ui';
import { parseTime } from '../engine/day';
import { storedAthlete } from '../storage';
import { colors, space } from '../theme';

const WEEKDAYS: [number, string][] = [[1, 'Seg'], [2, 'Ter'], [3, 'Qua'], [4, 'Qui'], [5, 'Sex'], [6, 'Sáb'], [7, 'Dom']];

type Draft = { id: string; title: string; weekdays: number[]; start: string; end: string };

// Blocks that repeat every week (classes, commute, work): they go into the day before anything else.
export default function FixedBlocks() {
  const athleteId = storedAthlete()?.id;
  const [items, setItems] = useState<Draft[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!athleteId) return;
    api.fixedBlocks(athleteId)
      .then((list: FixedBlock[]) => setItems(list.map((b) => ({ ...b }))))
      .catch(() => setError('Sem conexão: os blocos fixos só podem ser editados com internet.'));
  }, [athleteId]);

  function change(id: string, patch: Partial<Draft>) {
    setItems((list) => list?.map((b) => (b.id === id ? { ...b, ...patch } : b)) ?? null);
    setSaved(false);
  }

  const problems = (items ?? []).map((b) => {
    if (!b.title.trim()) return 'Dê um nome ao bloco.';
    if (!b.weekdays.length) return 'Escolha pelo menos um dia.';
    if (!parseTime(b.start) || !parseTime(b.end)) return 'Horários no formato 08:00.';
    if (parseTime(b.start) === parseTime(b.end)) return 'Início e fim iguais.';
    return null;
  });

  async function save() {
    if (!athleteId || !items) return;
    setBusy(true);
    try {
      const out = await api.putFixedBlocks(athleteId, items.map((b) => ({
        id: b.id, title: b.title.trim(), weekdays: b.weekdays,
        start: parseTime(b.start) as string, end: parseTime(b.end) as string,
      })));
      setItems(out.map((b) => ({ ...b })));
      setSaved(true);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? `Não salvou: ${e.message}` : 'Não salvou: sem conexão.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <EditorScreen title="Blocos fixos" overline="Toda semana" loading={!items && !error} error={error}>
      {items && (
        <>
          <T variant="hint">
            Aulas, deslocamentos, trabalho: o que não se negocia. Eles entram no dia antes dos blocos variáveis,
            que só ocupam as janelas que sobram. Um fim antes do início atravessa a meia-noite.
          </T>
          {items.map((b, i) => (
            <Panel key={b.id}>
              <Field label="Nome" value={b.title} onChangeText={(v) => change(b.id, { title: v })} maxLength={80}
                placeholder="Ex.: Aula, Ônibus, Estágio" />
              <Row style={{ flexWrap: 'wrap', gap: space.xs }}>
                {WEEKDAYS.map(([d, label]) => (
                  <Chip key={d} role="checkbox" label={label} selected={b.weekdays.includes(d)}
                    onPress={() => change(b.id, { weekdays: b.weekdays.includes(d)
                      ? b.weekdays.filter((x) => x !== d) : [...b.weekdays, d].sort() })} />
                ))}
              </Row>
              <Row>
                <View style={{ flex: 1 }}>
                  <Field label="Início" value={b.start} onChangeText={(v) => change(b.id, { start: v })} maxLength={5}
                    keyboardType="numbers-and-punctuation" placeholder="08:00" />
                </View>
                <View style={{ flex: 1 }}>
                  <Field label="Fim" value={b.end} onChangeText={(v) => change(b.id, { end: v })} maxLength={5}
                    keyboardType="numbers-and-punctuation" placeholder="12:00" />
                </View>
              </Row>
              {problems[i] && <T variant="hint" color={colors.warning}>{problems[i]}</T>}
              <Button tone="ghost" label="Remover" onPress={() => { setItems(items.filter((x) => x.id !== b.id)); setSaved(false); }} />
            </Panel>
          ))}
          <Button tone="secondary" icon="plus" label="Adicionar bloco fixo" disabled={items.length >= 30}
            onPress={() => { setItems([...items, { id: randomUUID(), title: '', weekdays: [1, 2, 3, 4, 5], start: '', end: '' }]); setSaved(false); }} />
          <Button label={busy ? 'Salvando…' : saved ? 'Salvo' : 'Salvar'} disabled={busy || saved || problems.some(Boolean)}
            onPress={save} />
        </>
      )}
    </EditorScreen>
  );
}
