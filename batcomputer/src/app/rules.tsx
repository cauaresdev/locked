import { randomUUID } from 'expo-crypto';
import { useEffect, useState } from 'react';

import { api } from '../api/client';
import type { Rule } from '../api/types';
import { EditorScreen } from '../components/EditorScreen';
import { Button, Checkbox, Field, Panel, Row, T } from '../components/ui';
import { storedAthlete } from '../storage';
import { colors } from '../theme';

type Draft = { id: string; trigger: string; action: string; active: boolean; uses: number };

const EXAMPLES: [string, string][] = [
  ['Se o cansaço bater às 15h', 'faço 20 minutos de revisão de questões em vez de abrir jogos ou redes'],
  ['Se eu pegar o celular durante um bloco', 'deixo ele em outro cômodo e volto ao bloco'],
  ['Se um bloco atrasar mais de 30 minutos', 'corto o bloco menos importante do dia, não o sono'],
];

// "If X, then Y": plans for the real moments the day goes off track. They show up in Modo Missão.
export default function Rules() {
  const athleteId = storedAthlete()?.id;
  const [items, setItems] = useState<Draft[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!athleteId) return;
    api.rules(athleteId)
      .then((list: Rule[]) => setItems(list.map((r) => ({ ...r }))))
      .catch(() => setError('Sem conexão: as regras só podem ser editadas com internet.'));
  }, [athleteId]);

  function change(id: string, patch: Partial<Draft>) {
    setItems((list) => list?.map((r) => (r.id === id ? { ...r, ...patch } : r)) ?? null);
    setSaved(false);
  }

  function add(trigger = 'Se ', action = '') {
    setItems([...(items ?? []), { id: randomUUID(), trigger, action, active: true, uses: 0 }]);
    setSaved(false);
  }

  function move(i: number, by: number) {
    if (!items) return;
    const next = [...items];
    const [r] = next.splice(i, 1);
    next.splice(i + by, 0, r);
    setItems(next);
    setSaved(false);
  }

  const invalid = (items ?? []).some((r) => !r.trigger.trim() || !r.action.trim());

  async function save() {
    if (!athleteId || !items) return;
    setBusy(true);
    try {
      const out = await api.putRules(athleteId, items.map((r) => ({
        id: r.id, trigger: r.trigger.trim(), action: r.action.trim(), active: r.active,
      })));
      setItems(out.map((r) => ({ ...r })));
      setSaved(true);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? `Não salvou: ${e.message}` : 'Não salvou: sem conexão.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <EditorScreen title="Regras" overline="Se X, então Y" loading={!items && !error} error={error}>
      {items && (
        <>
          <T variant="hint">
            Uma situação concreta e o que você faz nela, decidido antes. Durante o Modo Missão elas ficam a um toque,
            e cada vez que você segue uma, ela conta no fechamento do dia.
          </T>
          {items.map((r, i) => (
            <Panel key={r.id}>
              <Field label="Se…" value={r.trigger} onChangeText={(v) => change(r.id, { trigger: v })} maxLength={160} multiline />
              <Field label="Então…" value={r.action} onChangeText={(v) => change(r.id, { action: v })} maxLength={200} multiline />
              <Checkbox checked={r.active} onChange={(v) => change(r.id, { active: v })} accessibilityLabel="Regra ativa">
                <T style={{ flex: 1 }}>Ativa{r.uses ? ` · seguida ${r.uses} ${r.uses === 1 ? 'vez' : 'vezes'}` : ''}</T>
              </Checkbox>
              <Row>
                <Button style={{ flex: 1 }} tone="ghost" label="Subir" disabled={i === 0} onPress={() => move(i, -1)} />
                <Button style={{ flex: 1 }} tone="ghost" label="Descer" disabled={i === items.length - 1} onPress={() => move(i, 1)} />
                <Button style={{ flex: 1 }} tone="ghost" label="Remover"
                  onPress={() => { setItems(items.filter((x) => x.id !== r.id)); setSaved(false); }} />
              </Row>
            </Panel>
          ))}
          {items.length === 0 && (
            <Panel>
              <T variant="title">Exemplos</T>
              {EXAMPLES.map(([t, a]) => (
                <Button key={t} tone="secondary" label={`${t}, ${a}`} onPress={() => add(t, a)} />
              ))}
            </Panel>
          )}
          <Button tone="secondary" icon="plus" label="Nova regra" disabled={items.length >= 30} onPress={() => add()} />
          {invalid && <T variant="hint" color={colors.warning}>Cada regra precisa do “se” e do “então”.</T>}
          <Button label={busy ? 'Salvando…' : saved ? 'Salvo' : 'Salvar'} disabled={busy || saved || invalid} onPress={save} />
        </>
      )}
    </EditorScreen>
  );
}
