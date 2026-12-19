import * as Linking from 'expo-linking';

import { toast } from './components/Toast';

/**
 * The routine (habits, water, guided evening mobility, its reminders) moved to the Batcomputer app,
 * which reads and writes the same backend. Opens it on the given screen (scheme "batcomputer").
 */
export async function openBatcomputer(path: 'routine' | 'today' = 'routine'): Promise<void> {
  try {
    await Linking.openURL(`batcomputer:///${path}`);
  } catch {
    toast('Batcomputer não encontrado', 'A rotina do dia agora fica no Batcomputer. Instale-o neste celular.');
  }
}
