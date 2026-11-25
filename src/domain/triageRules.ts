import { IncidentType, LIMITS, SignalType } from "./types";

export interface TriageClassification {
  severity: number;
  category: IncidentType;
  language: string;
}

const FIRE_KEYWORDS = [
  "fire",
  "smoke",
  "flame",
  "flames",
  "burn",
  "burning",
  "explosion",
  "gas leak",
  "आग",
  "धुआं",
  "धुआँ",
  "जल",
  "ಬೆಂಕಿ",
  "ಹೊಗೆ",
  "ಉರಿ",
];

const MEDICAL_KEYWORDS = [
  "hurt",
  "injured",
  "injury",
  "bleeding",
  "blood",
  "unconscious",
  "fainted",
  "chest pain",
  "heart",
  "breathe",
  "breathing",
  "asthma",
  "ambulance",
  "doctor",
  "medical",
  "चोट",
  "खून",
  "बेहोश",
  "सांस",
  "दिल",
  "दर्द",
  "एम्बुलेंस",
  "ಗಾಯ",
  "ರಕ್ತ",
  "ಪ್ರಜ್ಞೆ",
  "ಉಸಿರು",
  "ನೋವು",
  "ಆಂಬ್ಯುಲೆನ್ಸ್",
];

const SECURITY_KEYWORDS = [
  "attack",
  "attacker",
  "weapon",
  "gun",
  "knife",
  "intruder",
  "threat",
  "fight",
  "violence",
  "trapped",
  "locked",
  "police",
  "हथियार",
  "हमला",
  "चाकू",
  "बंदूक",
  "पुलिस",
  "फंसा",
  "ದಾಳಿ",
  "ಆಯುಧ",
  "ಚಾಕು",
  "ಪೊಲೀಸ್",
  "ಸಿಕ್ಕಿಹಾಕಿಕೊಂಡ",
];

const HIGH_URGENCY_KEYWORDS = [
  "trapped",
  "unconscious",
  "bleeding",
  "explosion",
  "gun",
  "knife",
  "can't breathe",
  "cannot breathe",
  "spreading",
  "आग लगी",
  "बेहोश",
  "खून",
  "ಬೆಂಕಿ ಇದೆ",
  "ಪ್ರಜ್ಞೆ",
  "ರಕ್ತ",
];

export function detectLanguage(text: string): string {
  if (/[\u0900-\u097F]/.test(text)) {
    return "HI";
  }
  if (/[\u0C80-\u0CFF]/.test(text)) {
    return "KN";
  }
  return "EN";
}

function includesAny(normalizedText: string, keywords: string[]): boolean {
  return keywords.some((kw) => normalizedText.includes(kw));
}

export function classifyByRules(
  signalType: SignalType,
  text?: string | null
): TriageClassification {
  if (signalType === "SOS" && (!text || text.trim().length === 0)) {
    return {
      severity: 4,
      category: "GENERAL",
      language: "EN",
    };
  }

  const content = (text ?? "").trim();
  if (content.length === 0) {
    return {
      severity: signalType === "VOICE" ? 3 : 2,
      category: "GENERAL",
      language: "EN",
    };
  }

  const lower = content.toLowerCase();
  const language = detectLanguage(content);

  let category: IncidentType = "GENERAL";
  let baseSeverity = 2;

  if (includesAny(lower, FIRE_KEYWORDS)) {
    category = "FIRE";
    baseSeverity = 4;
  } else if (includesAny(lower, MEDICAL_KEYWORDS)) {
    category = "MEDICAL";
    baseSeverity = 4;
  } else if (includesAny(lower, SECURITY_KEYWORDS)) {
    category = "SECURITY";
    baseSeverity = 4;
  }

  if (includesAny(lower, HIGH_URGENCY_KEYWORDS)) {
    baseSeverity = Math.min(LIMITS.MAX_SEVERITY, baseSeverity + 1);
  }

  const clamped = Math.max(
    LIMITS.MIN_SEVERITY,
    Math.min(LIMITS.MAX_SEVERITY, Math.round(baseSeverity))
  );

  return {
    severity: clamped,
    category,
    language,
  };
}

const VALID_CATEGORIES = new Set<IncidentType>([
  "FIRE",
  "MEDICAL",
  "SECURITY",
  "GENERAL",
]);

export function validateProviderTriageOutput(
  output: unknown
): TriageClassification | null {
  if (!output || typeof output !== "object") {
    return null;
  }
  const candidate = output as Record<string, unknown>;
  const severity = candidate.severity;
  const category = candidate.category;
  const language = candidate.language;

  if (
    typeof severity !== "number" ||
    !Number.isInteger(severity) ||
    severity < LIMITS.MIN_SEVERITY ||
    severity > LIMITS.MAX_SEVERITY
  ) {
    return null;
  }

  if (typeof category !== "string" || !VALID_CATEGORIES.has(category as IncidentType)) {
    return null;
  }

  const normalizedLanguage =
    typeof language === "string" && language.trim().length > 0
      ? language.trim().toUpperCase()
      : "EN";

  return {
    severity,
    category: category as IncidentType,
    language: normalizedLanguage,
  };
}
