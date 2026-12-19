import * as Linking from 'expo-linking';

import { toast } from './components/Toast';

/**
 * Opens a screen of the Kinetic app (scheme "knightfall"): Batcomputer is the bridge to it, never a
 * copy of it. Without Kinetic on the phone, says so instead of failing silently.
 */
export async function openKinetic(path: 'today' | 'early-bird' | 'nutrition' | 'progress'): Promise<void> {
  try {
    await Linking.openURL(`knightfall:///${path}`);
  } catch {
    toast('Kinetic não encontrado', 'Instale o Kinetic neste celular para abrir o treino e o Early Bird.');
  }
}
