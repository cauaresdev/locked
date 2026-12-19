import { useEffect, useState } from 'react';

import { api } from '../api/client';
import { EditorScreen } from '../components/EditorScreen';
import { Button, Field, Panel, Row, T } from '../components/ui';
import { cachedDay } from '../command';
import { isoDay } from '../engine/day';
import { storedAthlete } from '../storage';
import { colors } from '../theme';

const MAX = 8;

// The environment checklist shown before every Modo Missão timer.
export default function Checklist() {
  const athleteId = storedAthlete()?.id;
  const [items, setItems] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!athleteId) return;
    const day = isoDay();
    api.commandDay(athleteId, day)
      .then((d) => setItems(d.checklist))
      .catch(() => {
        const cached = cachedDay(day);
        if (cached) setItems(cached.checklist);
        setError('Sem conexão: a lista só pode ser salva com internet.');
      });
  }, [athleteId]);

  const invalid = (items ?? []).some((i) => !i.trim());

  async function save() {
    if (!athleteId || !items) return;
    setBusy(true);
    try {
      setItems(await api.putChecklist(athleteId, items.map((i) => i.trim())));
      setSaved(true);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? `Não salvou: ${e.message}` : 'Não salvou: sem conexão.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <EditorScreen title="Checklist" overline="Antes do Modo Missão" loading={!items && !error} error={error}>
      {items && (
        <>
          <T variant="hint">
            Até {MAX} itens curtos, conferidos em dez segundos antes do cronômetro começar. Sem itens, o bloco começa direto.
          </T>
          {items.map((item, i) => (
            <Panel key={i}>
              <Row>
                <Field label={`Item ${i + 1}`} value={item} maxLength={80}
                  onChangeText={(v) => { setItems(items.map((x, j) => (j === i ? v : x))); setSaved(false); }} />
              </Row>
              <Button tone="ghost" label="Remover" onPress={() => { setItems(items.filter((_, j) => j !== i)); setSaved(false); }} />
            </Panel>
          ))}
          <Button tone="secondary" icon="plus" label="Adicionar item" disabled={items.length >= MAX}
            onPress={() => { setItems([...items, '']); setSaved(false); }} />
          {invalid && <T variant="hint" color={colors.warning}>Itens vazios não podem ser salvos.</T>}
          <Button label={busy ? 'Salvando…' : saved ? 'Salvo' : 'Salvar'} disabled={busy || saved || invalid} onPress={save} />
        </>
      )}
    </EditorScreen>
  );
}
