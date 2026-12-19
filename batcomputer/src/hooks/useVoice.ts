import * as Speech from 'expo-speech';
import { useCallback, useState } from 'react';

import { setVoiceMuted, voiceMuted } from '../storage';

/** Short spoken cues over the user's own music, same voice as Kinetic. */
export function useVoice() {
  const [muted, setMuted] = useState(voiceMuted);

  const say = useCallback((text: string) => {
    if (voiceMuted()) return;
    Speech.stop();
    Speech.speak(text, { language: 'pt-BR', rate: 1.05, pitch: 0.85 });
  }, []);

  const toggle = useCallback(() => {
    const next = !voiceMuted();
    setVoiceMuted(next);
    if (next) Speech.stop();
    setMuted(next);
  }, []);

  return { say, muted, toggle };
}
