import type { IncidentType, SignalType } from "./types";

export interface TriageResult {
  severity: number;
  category: IncidentType;
  language: string;
}

const FIRE_KEYWORDS = [
  "fire", "smoke", "burn", "burning", "flame", "flames", "blast", "explosion",
  "आग", "धुआं", "धुआँ", "जल", "लपट",
  "ಬೆಂಕಿ", "ಹೊಗೆ", "ಉರಿ",
];

const MEDICAL_KEYWORDS = [
  "bleed", "bleeding", "unconscious", "heart", "breath", "breathing", "injured",
  "injury", "fracture", "pain", "choking", "ambulance", "medical", "fainted",
  "खून", "सांस", "बेहोश", "चोट", "दर्द", "दिल", "एम्बुलेंस",
  "ರಕ್ತ", "ಉಸಿರು", "ಪ್ರಜ್ಞೆ", "ಗಾಯ", "ನೋವು", "ಆಸ್ಪತ್ರೆ",
];

const SECURITY_KEYWORDS = [
  "intruder", "weapon", "gun", "knife", "attack", "assault", "threat", "robbery",
  "lockdown", "security", "police", "fighting",
  "हमला", "हथियार", "चाकू", "पुलिस", "चोर", "खतरा",
  "ದಾಳಿ", "ಆಯುಧ", "ಪೊಲೀಸ್", "ಕಳ್ಳ",
];

/**
 * FR-03: Detect EN / HI (Devanagari) / KN (Kannada) script.
 */
export function detectLanguage(text: string | null | undefined): string {
  if (!text) return "EN";
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp >= 0x0900 && cp <= 0x097f) return "HI";
    if (cp >= 0x0c80 && cp <= 0x0cff) return "KN";
  }
  return "EN";
}

/**
 * FR-03: Deterministic rule-based triage & fallback (always returns severity 1..5).
 */
export function classifyByRules(signalType: SignalType, text: string | null | undefined): TriageResult {
  const language = detectLanguage(text);
  if (signalType === "SOS") {
    return { severity: 5, category: "GENERAL", language };
  }

  const lower = (text ?? "").toLowerCase();
  const hasFire = FIRE_KEYWORDS.some((kw) => lower.includes(kw));
  const hasMedical = MEDICAL_KEYWORDS.some((kw) => lower.includes(kw));
  const hasSecurity = SECURITY_KEYWORDS.some((kw) => lower.includes(kw));

  if (hasFire) {
    const critical = lower.includes("trapped") || lower.includes("flame") || lower.includes("धुआं") || lower.includes("ಬೆಂಕಿ");
    return { severity: critical ? 5 : 4, category: "FIRE", language };
  }
  if (hasMedical) {
    const critical = lower.includes("unconscious") || lower.includes("breath") || lower.includes("bleed") || lower.includes("बेहोश") || lower.includes("ಪ್ರಜ್ಞೆ");
    return { severity: critical ? 5 : 4, category: "MEDICAL", language };
  }
  if (hasSecurity) {
    return { severity: 4, category: "SECURITY", language };
  }
  return { severity: 3, category: "GENERAL", language };
}

/**
 * FR-03 / BV-16..22: Strictly validate provider output (integer 1..5, valid category).
 * Returns null if malformed so caller falls back to classifyByRules.
 */
export function validateProviderTriageOutput(raw: unknown): TriageResult | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const sev = obj.severity;
  if (typeof sev !== "number" || !Number.isInteger(sev) || sev < 1 || sev > 5) {
    return null;
  }
  const cat = typeof obj.category === "string" ? obj.category.trim().toUpperCase() : "";
  if (cat !== "FIRE" && cat !== "MEDICAL" && cat !== "SECURITY" && cat !== "GENERAL") {
    return null;
  }
  const lang = typeof obj.language === "string" && obj.language.trim() ? obj.language.trim().toUpperCase() : "EN";
  return { severity: sev, category: cat, language: lang };
}
