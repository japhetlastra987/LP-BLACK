import { CueVoiceGender, GuideLanguage } from '../types/audio';

/**
 * Smart Cue Generator (TTS) using the browser's Web Speech Synthesis API.
 * Instantly speaks custom band cues in Spanish or English with no cloud API required.
 */
class SpeechCueEngine {
  private lastSpokenAt = 0;

  public speak(
    text: string,
    language: GuideLanguage = 'es',
    gender: CueVoiceGender = 'female'
  ): boolean {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return false;
    }
    const clean = text.trim();
    if (!clean) return false;

    const now = performance.now();
    if (now - this.lastSpokenAt < 180) return false;
    this.lastSpokenAt = now;

    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      const targetLang = language === 'es' ? 'es' : 'en';
      utter.lang = language === 'es' ? 'es-MX' : 'en-US';
      utter.rate = 1.08;
      utter.pitch = gender === 'female' ? 1.12 : 0.88;
      utter.volume = 0.95;

      const voices = window.speechSynthesis.getVoices();
      const matchingLang = voices.filter((v) =>
        v.lang.toLowerCase().startsWith(targetLang)
      );
      if (matchingLang.length > 0) {
        const preferred = matchingLang.find((v) => {
          const n = v.name.toLowerCase();
          return gender === 'female'
            ? n.includes('female') ||
                n.includes('paulina') ||
                n.includes('monica') ||
                n.includes('samantha') ||
                n.includes('sabina') ||
                n.includes('helena') ||
                n.includes('sofia')
            : n.includes('male') ||
                n.includes('jorge') ||
                n.includes('diego') ||
                n.includes('carlos') ||
                n.includes('david') ||
                n.includes('alex');
        });
        utter.voice = preferred ?? matchingLang[0];
      }

      window.speechSynthesis.speak(utter);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Dynamic Guide Voice: Announces section jump or loop repeat with natural count-in
   * (e.g. "Coro, 2, 3, 4" / "Chorus, 2, 3, 4").
   */
  public announceSectionJump(
    sectionLabel: string,
    language: GuideLanguage = 'es',
    beatsPerBar = 4,
    gender: CueVoiceGender = 'female'
  ): boolean {
    const cleanLabel = sectionLabel.replace(/\s+\d+$/, '').trim();
    const count =
      beatsPerBar === 3
        ? language === 'es'
          ? '2, 3'
          : '2, 3'
        : beatsPerBar === 6
          ? '2, 3, 4, 5, 6'
          : '2, 3, 4';
    const phrase = `${cleanLabel}, ${count}`;
    return this.speak(phrase, language, gender);
  }

  /** Smart count-in after pause or spontaneous moment */
  public announceCountIn(
    bars: 1 | 2 = 1,
    beatsPerBar = 4,
    language: GuideLanguage = 'es',
    gender: CueVoiceGender = 'female'
  ): boolean {
    const oneBar =
      beatsPerBar === 3
        ? language === 'es'
          ? '1, 2, 3'
          : '1, 2, 3'
        : '1, 2, 3, 4';
    const phrase = bars === 2 ? `${oneBar}, ${oneBar}` : oneBar;
    return this.speak(phrase, language, gender);
  }

  public stop() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }
}

export const speechCueEngine = new SpeechCueEngine();
