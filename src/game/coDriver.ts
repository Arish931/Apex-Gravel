import type { AudioEngine } from './audioEngine';
import type { NoteStyle } from './stages';
import {
  formatPaceNoteText,
  generatePaceNotesFromTrack,
  type PaceNote,
  type RallyTrackData,
} from './trackMath';

const MALE_VOICE_RE =
  /Daniel|Alex|David|Mark|Guy|George|Ryan|Arthur|Oliver|Fred|Aaron|Tom|Liam|James|Andrew|Brian|Eric|Steffan|Christopher|Male|UK English Male/i;
const FEMALE_VOICE_RE =
  /Samantha|Victoria|Karen|Moira|Tessa|Fiona|Zira|Hazel|Susan|Catherine|Sonia|Libby|Jenny|Aria|Ava|Emma|Female|UK English Female/i;

export function selectMaleVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const enVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const pool = enVoices.length ? enVoices : voices;
  const explicitMale = pool.find((v) => MALE_VOICE_RE.test(v.name));
  if (explicitMale) return explicitMale;
  const nonFemale = pool.find((v) => !FEMALE_VOICE_RE.test(v.name));
  return nonFemale ?? pool[0];
}

export class CoDriverSystem {
  public leadTime = 3.0;
  public style: NoteStyle = 'numerical';
  public notes: PaceNote[] = [];
  public nextIndex = 0;
  private lastImpactSpeak = 0;
  private lastSpokenPhrase = '';
  private lastSpokenAt = 0;
  private readonly audio: AudioEngine;
  private maleVoice: SpeechSynthesisVoice | null = null;

  constructor(audio: AudioEngine) {
    this.audio = audio;
    this.refreshVoice();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.addEventListener?.('voiceschanged', () => this.refreshVoice());
      } catch {
        // Ignore if SpeechSynthesis lacks addEventListener
      }
    }
  }

  public refreshVoice(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const voices = window.speechSynthesis.getVoices();
      const picked = selectMaleVoice(voices);
      if (picked) this.maleVoice = picked;
    } catch {
      // Ignore in headless environments
    }
  }

  public generateFromTrack(track: RallyTrackData): void {
    this.notes = generatePaceNotesFromTrack(track);
    this.nextIndex = 0;
    this.lastSpokenPhrase = '';
    this.lastSpokenAt = 0;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  public update(
    carS: number,
    speedMs: number,
    airborneTime: number,
    latG: number,
    impactFlag: boolean,
    onDisplay: (note: PaceNote, text: string) => void
  ): void {
    if (this.nextIndex >= this.notes.length) return;
    const note = this.notes[this.nextIndex];
    const dist = note.s - carS;
    const effSpeed = Math.max(9.0, speedMs);
    const timeToCorner = dist / effSpeed;

    if (timeToCorner <= this.leadTime && !note.called) {
      note.called = true;
      const text = formatPaceNoteText(note, this.style);
      onDisplay(note, text);
      // Speak the exact displayed pace note (convert bullet separators to natural pauses)
      const spokenText = text.replace(/\s*·\s*/g, ', ');
      this.speak(spokenText, airborneTime, latG, false);
      this.nextIndex++;
    } else if (dist < -12) {
      note.called = true;
      this.nextIndex++;
    }

    if (impactFlag && performance.now() - this.lastImpactSpeak > 3200) {
      this.lastImpactSpeak = performance.now();
      this.speak('Careful! Heavy impact!', airborneTime, latG, true);
    }
  }

  public speak(phrase: string, airborneTime: number, latG: number, startled: boolean): void {
    if (this.audio.muted) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!startled && phrase === this.lastSpokenPhrase && now - this.lastSpokenAt < 4500) {
      return;
    }
    this.lastSpokenPhrase = phrase;
    this.lastSpokenAt = now;
    this.audio.triggerBeep(1240, 0.045);

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      if (!this.maleVoice) this.refreshVoice();
      if (startled || window.speechSynthesis.speaking) {
        window.speechSynthesis.cancel();
      }
      const u = new SpeechSynthesisUtterance(phrase);
      if (this.maleVoice) {
        u.voice = this.maleVoice;
      }
      // Deep, focused male co-driver register (0.82 - 0.94)
      let pitch = 0.84;
      let rate = 1.06;
      if (airborneTime > 0.14) {
        pitch = 0.92;
        rate = 1.14;
      } else if (startled) {
        pitch = 0.96;
        rate = 1.18;
      } else if (latG > 0.85) {
        pitch = 0.88;
        rate = 1.12;
      }
      u.pitch = pitch;
      u.rate = rate;
      u.volume = 0.92;
      window.speechSynthesis.speak(u);
    } catch {
      // SpeechSynthesis is optional in headless environments
    }
  }
}
