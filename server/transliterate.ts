import { GoogleGenAI } from '@google/genai';

// Common agri-domain & Telangana/AP place/name lexicon for crisp instant phonetic fallback
const PHONETIC_DICT: Record<string, { hi: string; te: string }> = {
  reddy: { hi: 'रेड्डी', te: 'రెడ్డి' },
  rao: { hi: 'राव', te: 'రావు' },
  naidu: { hi: 'नायडू', te: 'నాయుడు' },
  goud: { hi: 'गौड़', te: 'గౌడ్' },
  devi: { hi: 'देवी', te: 'దేవి' },
  babu: { hi: 'बाबू', te: 'బాబు' },
  kumar: { hi: 'कुमार', te: 'కుమార్' },
  srinivas: { hi: 'श्रीनिवास', te: 'శ్రీనివాస్' },
  lakshmi: { hi: 'लक्ष्मी', te: 'లక్ష్మి' },
  venkatesh: { hi: 'वेंकटेश', te: 'వెంకటేష్' },
  padma: { hi: 'पद्मा', te: 'పద్మ' },
  mallikarjun: { hi: 'मल्लिकार्जुन', te: 'మల్లికార్జున్' },
  ramesh: { hi: 'रमेश', te: 'రమేష్' },
  suresh: { hi: 'सुरेश', te: 'సురేష్' },
  anil: { hi: 'अनिल', te: 'అనిల్' },
  ananya: { hi: 'अनन्या', te: 'అనన్య' },
  rajesh: { hi: 'राजेश', te: 'రాజేష్' },
  rakesh: { hi: 'राकेश', te: 'రాకేష్' },
  fpo: { hi: 'एफपीओ', te: 'ఎఫ్‌పీఓ' },
  yard: { hi: 'यार्ड', te: 'యార్డ్' },
  hub: { hi: 'हब', te: 'హబ్' },
  mandi: { hi: 'मंडी', te: 'మండి' },
  centre: { hi: 'केंद्र', te: 'కేంద్రం' },
  center: { hi: 'केंद्र', te: 'కేంద్రం' },
  godown: { hi: 'गोदाम', te: 'గోదాం' },
  mill: { hi: 'मिल', te: 'మిల్లు' },
  road: { hi: 'रोड', te: 'రోడ్డు' },
  gate: { hi: 'गेट', te: 'గేటు' },
  hyderabad: { hi: 'हैदराबाद', te: 'హైదరాబాద్' },
  nalgonda: { hi: 'नलगोंडा', te: 'నల్గొండ' },
  miryalaguda: { hi: 'मिर्यालगुडा', te: 'మిర్యాలగూడ' },
  suryapet: { hi: 'सूर्यापेट', te: 'సూర్యాపేట' },
  devarakonda: { hi: 'देवरकोंडा', te: 'దేవరకొండ' },
  haliya: { hi: 'हलिया', te: 'హాలియా' },
  choutuppal: { hi: 'चौटुप्पल', te: 'చౌటుప్పల్' },
  guntur: { hi: 'गुंटूर', te: 'గుంటూరు' },
  warangal: { hi: 'वारंगल', te: 'వరంగల్' },
  vijayawada: { hi: 'विजयवाड़ा', te: 'విజయవాడ' },
  khammam: { hi: 'खम्मम', te: 'ఖమ్మం' },
  tenali: { hi: 'तेनाली', te: 'తెనాలి' },
  telangana: { hi: 'तेलंगाना', te: 'తెలంగాణ' },
  andhra: { hi: 'आंध्र', te: 'ఆంధ్ర' },
  pradesh: { hi: 'प्रदेश', te: 'ప్రదేశ్' },
  foods: { hi: 'फूड्स', te: 'ఫుడ్స్' },
  exports: { hi: 'एक्सपोर्ट्स', te: 'ఎక్స్‌పోర్ట్స్' },
  agro: { hi: 'एग्रो', te: 'ఆగ్రో' },
  grain: { hi: 'ग्रेन', te: 'గ్రెయిన్' },
  fresh: { hi: 'फ्रेश', te: 'ఫ్రెష్' },
  deccan: { hi: 'डेक्कन', te: 'డెక్కన్' },
  krishna: { hi: 'कृष्णा', te: 'కృష్ణ' },
  bharat: { hi: 'भारत', te: 'భారత్' },
  sona: { hi: 'सोना', te: 'సోనా' },
  masoori: { hi: 'मसूरी', te: 'మసూరి' },
  bpt: { hi: 'बीपीटी', te: 'బీపీటీ' },
  teja: { hi: 'तेजा', te: 'తేజ' },
  lokwan: { hi: 'लोकवन', te: 'లోక్‌వన్' },
  sharbati: { hi: 'शरबती', te: 'శర్బతి' },
  arka: { hi: 'अर्का', te: 'అర్క' },
  rakshak: { hi: 'रक्षक', te: 'రక్షక్' },
  nasik: { hi: 'नासिक', te: 'నాసిక్' },
  red: { hi: 'रेड', te: 'రెడ్' },
  rice: { hi: 'धान', te: 'వరి' },
  paddy: { hi: 'धान', te: 'వరి' },
  wheat: { hi: 'गेहूँ', te: 'గోధుమ' },
  tomato: { hi: 'टमाटर', te: 'టమాటా' },
  onion: { hi: 'प्याज', te: 'ఉల్లిపాయ' },
  chilli: { hi: 'मिर्च', te: 'మిర్చి' },
};

// Lightweight syllable phonetic fallback for Latin → Devanagari & Telugu
const CONS_MAP: Array<[string, string, string]> = [
  ['sh', 'श', 'శ'],
  ['ch', 'च', 'చ'],
  ['th', 'थ', 'థ'],
  ['dh', 'ध', 'ధ'],
  ['kh', 'ख', 'ఖ'],
  ['gh', 'घ', 'ఘ'],
  ['bh', 'भ', 'భ'],
  ['ph', 'फ', 'ఫ'],
  ['k', 'क', 'క'],
  ['g', 'ग', 'గ'],
  ['c', 'क', 'క'],
  ['j', 'ज', 'జ'],
  ['t', 'त', 'త'],
  ['d', 'द', 'ద'],
  ['n', 'न', 'న'],
  ['p', 'प', 'ప'],
  ['f', 'फ', 'ఫ'],
  ['b', 'ब', 'బ'],
  ['m', 'म', 'మ'],
  ['y', 'य', 'య'],
  ['r', 'र', 'ర'],
  ['l', 'ल', 'ల'],
  ['v', 'व', 'వ'],
  ['w', 'व', 'వ'],
  ['s', 'स', 'స'],
  ['h', 'ह', 'హ'],
  ['z', 'ज़', 'జ'],
];

const VOWEL_INDEP: Array<[string, string, string]> = [
  ['aa', 'आ', 'ఆ'],
  ['ee', 'ई', 'ఈ'],
  ['oo', 'ऊ', 'ఊ'],
  ['ai', 'ऐ', 'ఐ'],
  ['au', 'औ', 'ఔ'],
  ['a', 'अ', 'అ'],
  ['i', 'इ', 'ఇ'],
  ['u', 'उ', 'ఉ'],
  ['e', 'ए', 'ఎ'],
  ['o', 'ओ', 'ఒ'],
];

const VOWEL_MATRA: Array<[string, string, string]> = [
  ['aa', 'ा', 'ా'],
  ['ee', 'ी', 'ీ'],
  ['oo', 'ू', 'ూ'],
  ['ai', 'ै', 'ై'],
  ['au', 'ौ', 'ౌ'],
  ['a', '', ''],
  ['i', 'ि', 'ి'],
  ['u', 'ु', 'ు'],
  ['e', 'े', 'ె'],
  ['o', 'ो', 'ో'],
];

function transliterateToken(token: string, target: 'hi' | 'te'): string {
  const clean = token.trim();
  if (!clean) return '';
  if (/^[0-9.,₹:/-]+$/.test(clean)) return clean;
  const lower = clean.toLowerCase();
  if (PHONETIC_DICT[lower]) return PHONETIC_DICT[lower][target];

  // Already in Devanagari or Telugu script
  if (target === 'hi' && /[\u0900-\u097F]/.test(clean)) return clean;
  if (target === 'te' && /[\u0C00-\u0C7F]/.test(clean)) return clean;

  let out = '';
  let i = 0;
  let prevWasCons = false;

  while (i < lower.length) {
    let matched = false;
    const rest = lower.slice(i);

    for (const [lat, hiC, teC] of CONS_MAP) {
      if (rest.startsWith(lat)) {
        if (prevWasCons) {
          out += target === 'hi' ? '्' : '్';
        }
        out += target === 'hi' ? hiC : teC;
        i += lat.length;
        prevWasCons = true;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    const list = prevWasCons ? VOWEL_MATRA : VOWEL_INDEP;
    for (const [lat, hiV, teV] of list) {
      if (rest.startsWith(lat)) {
        out += target === 'hi' ? hiV : teV;
        i += lat.length;
        prevWasCons = false;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    out += clean[i];
    i += 1;
    prevWasCons = false;
  }

  return out;
}

export function fallbackTransliterate(text: string): { hi: string; te: string } {
  const parts = (text || '').split(/(\s+|[,./()-]+)/);
  const hi = parts.map((p) => (/^[a-zA-Z]+$/.test(p) ? transliterateToken(p, 'hi') : p)).join('');
  const te = parts.map((p) => (/^[a-zA-Z]+$/.test(p) ? transliterateToken(p, 'te') : p)).join('');
  return { hi: hi.trim() || text, te: te.trim() || text };
}

/**
 * Phonetic transliteration into Hindi (Devanagari) & Telugu.
 * Uses Gemini API server-side when GEMINI_API_KEY is available, with deterministic phonetic fallback.
 */
export async function transliterateNameOrPlace(text: string): Promise<{
  en: string;
  hi: string;
  te: string;
  source: 'gemini' | 'phonetic';
}> {
  const trimmed = (text || '').trim();
  if (!trimmed) return { en: '', hi: '', te: '', source: 'phonetic' };

  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const interaction = await Promise.race([
        ai.interactions.create({
          model: 'gemini-helium',
          input: `Transliterate this Indian name or place PHONETICALLY (sound it out, do NOT translate meaning; keep digits/IDs as Latin digits) into Hindi Devanagari and Telugu script. Return ONLY valid JSON {"hi":"...","te":"..."}. Text: "${trimmed}"`,
          store: false,
        }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
      ]);
      const modelStep = interaction.steps?.find((s) => s.type === 'model_output');
      const textContent = modelStep && 'content' in modelStep
        ? modelStep.content?.find((c) => c.type === 'text')
        : undefined;
      const raw = (textContent && 'text' in textContent ? String(textContent.text || '') : '').trim();
      const jsonMatch = /\{[\s\S]*\}/.exec(raw);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as { hi?: string; te?: string };
        if (parsed.hi && parsed.te) {
          return { en: trimmed, hi: parsed.hi, te: parsed.te, source: 'gemini' };
        }
      }
    } catch {
      // gracefully fall through to deterministic phonetic engine
    }
  }

  const fb = fallbackTransliterate(trimmed);
  return { en: trimmed, hi: fb.hi, te: fb.te, source: 'phonetic' };
}
