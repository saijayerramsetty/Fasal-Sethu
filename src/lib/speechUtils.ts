import type { LangCode } from '../shared/types.ts';

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

export interface SpeechRecognitionEventLike {
  results: ArrayLike<{
    isFinal?: boolean;
    0?: { transcript?: string };
  }>;
}

type SpeechCtor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionCtor(): SpeechCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function getSpeechLocale(lang: LangCode): string {
  switch (lang) {
    case 'hi':
      return 'hi-IN';
    case 'te':
      return 'te-IN';
    default:
      return 'en-IN';
  }
}

export function normalizeIndicDigits(input: string): string {
  // Convert Devanagari (०-९) and Telugu (౦-౯) digits to Latin 0-9
  return input
    .replace(/[\u0966-\u096F]/g, (ch) => String(ch.charCodeAt(0) - 0x0966))
    .replace(/[\u0C66-\u0C6F]/g, (ch) => String(ch.charCodeAt(0) - 0x0C66));
}

const WORD_NUMBERS: Record<string, number> = {
  // English
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  // Hindi (0-99 essentials)
  शून्य: 0, एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5, छह: 6, छः: 6, सात: 7, आठ: 8, नौ: 9,
  दस: 10, ग्यारह: 11, बारह: 12, तेरह: 13, चौदह: 14, पंद्रह: 15, पन्द्रह: 15, सोलह: 16, सत्रह: 17, अठारह: 18, उन्नीस: 19,
  बीस: 20, इक्कीस: 21, बाईस: 22, तेईस: 23, चौबीस: 24, पच्चीस: 25, छब्बीस: 26, सत्ताईस: 27, अट्ठाईस: 28, उनतीस: 29,
  तीस: 30, इकतीस: 31, बत्तीस: 32, तैंतीस: 33, चौंतीस: 34, पैंतीस: 35, छत्तीस: 36, सैंतीस: 37, अड़तीस: 38, उनतालीस: 39,
  चालीस: 40, इकतालीस: 41, बयालीस: 42, तैंतालीस: 43, चवालीस: 44, पैंतालीस: 45, छियालीस: 46, सैंतालीस: 47, अड़तालीस: 48, उनचास: 49,
  पचास: 50, पचपन: 55, साठ: 60, पैंसठ: 65, सत्तर: 70, पचहत्तर: 75, अस्सी: 80, पचासी: 85, नब्बे: 90, पचानवे: 95,
  // Telugu
  సున్నా: 0, ఒకటి: 1, రెండు: 2, మూడు: 3, నాలుగు: 4, ఐదు: 5, ఆరు: 6, ఏడు: 7, ఎనిమిది: 8, తొమ్మిది: 9,
  పది: 10, పదిహేను: 15, ఇరవై: 20, ఇరవైఐదు: 25, ముప్పై: 30, నలభై: 40, యాభై: 50, అరవై: 60,
  డెబ్బై: 70, ఎనభై: 80, తొంభై: 90,
};

const MULTIPLIERS: Record<string, number> = {
  hundred: 100, सौ: 100, వంద: 100, వందలు: 100,
  thousand: 1000, हजार: 1000, हज़ार: 1000, వేయి: 1000, వేలు: 1000,
  lakh: 100000, lac: 100000, लाख: 100000, లక్ష: 100000, లక్షలు: 100000,
};

/**
 * Parse spoken text in EN/HI/TE into a clean Latin numeric string (e.g. "32000", "15.5").
 * Returns null if no valid positive number can be parsed so the user can retry or type.
 */
export function parseSpokenNumber(rawTranscript: string): string | null {
  const normalized = normalizeIndicDigits(rawTranscript || '')
    .toLowerCase()
    .replace(/₹|rs\.?|rupees|रुपये|रूपये|రూపాయలు|tonnes?|tons?|टन|టన్నులు|టన్ను|kg|quintal/gi, ' ')
    .replace(/,/g, '')
    .trim();

  // Direct numeric match first (handles "32000", "15.5", "30 टन", etc.)
  const digitMatch = normalized.match(/-?\d+(?:\.\d+)?/);
  if (digitMatch) {
    const val = Number(digitMatch[0]);
    if (Number.isFinite(val) && val >= 0) {
      return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(2)));
    }
  }

  // Handle "point" / "half" common phrasing
  const cleanedTokens = normalized
    .replace(/[.।]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  let total = 0;
  let current = 0;
  let inDecimal = false;
  let decimalPlace = 0.1;
  let matchedAny = false;

  for (const tok of cleanedTokens) {
    if (tok === 'point' || tok === 'dot' || tok === 'दशमलव' || tok === 'పాయింట్') {
      inDecimal = true;
      continue;
    }
    if (tok === 'half' || tok === 'आधा' || tok === 'అర') {
      current += 0.5;
      matchedAny = true;
      continue;
    }
    if (tok in WORD_NUMBERS) {
      if (inDecimal) {
        current += WORD_NUMBERS[tok] * decimalPlace;
        decimalPlace /= 10;
      } else {
        current += WORD_NUMBERS[tok];
      }
      matchedAny = true;
      continue;
    }
    if (!inDecimal && tok in MULTIPLIERS) {
      const mul = MULTIPLIERS[tok];
      if (current === 0) current = 1;
      if (mul >= 1000) {
        total += current * mul;
        current = 0;
      } else {
        current *= mul;
      }
      matchedAny = true;
    }
  }

  if (!matchedAny) return null;
  const finalVal = total + current;
  if (!Number.isFinite(finalVal) || finalVal <= 0) return null;
  return Number.isInteger(finalVal) ? String(finalVal) : String(Number(finalVal.toFixed(2)));
}

export function formatAudioDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
