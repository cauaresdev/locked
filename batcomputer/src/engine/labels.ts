import type { BlockKind, BlockStatus } from '../api/types';

export const KIND_LABEL: Record<BlockKind, string> = {
  study: 'Estudo',
  work: 'Trabalho',
  task: 'Tarefa',
  training: 'Treino extra',
  rest: 'Pausa',
  other: 'Outro',
};

export const KINDS = Object.keys(KIND_LABEL) as BlockKind[];

export const STATUS_LABEL: Record<BlockStatus, string> = {
  planned: 'Planejado',
  done: 'Feito',
  partial: 'Em parte',
  skipped: 'Pulado',
};

export const DURATIONS = [25, 50, 90, 120];

/** Objective reasons offered for a missed block; free text is always allowed too. */
export const MISS_REASONS = ['Cansaço', 'Imprevisto', 'Distração', 'Subestimei o tempo', 'Outra prioridade', 'Atrasei o início'];

/** "1 h 20" / "45 min" */
export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}
