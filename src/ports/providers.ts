import type { IncidentType } from "@/domain/types";

export interface TriageOutput {
  severity: number;
  category: IncidentType;
  language: string;
}

export interface TriageProvider {
  triage(input: { text: string; languageHint?: string }): Promise<TriageOutput>;
}

export interface TranscriptionProvider {
  transcribe(input: { audioRef: string }): Promise<{ transcript: string; language: string }>;
}

export interface NotificationProvider {
  send(input: {
    channel: string;
    contact: string;
    message: string;
    dispatchKey: string;
  }): Promise<void>;
}

export interface HelplineRecord {
  name: string;
  type: string;
  phone: string;
  distanceMeters?: number;
}

export interface HelplineLocator {
  findNearby(input: { latitude: number; longitude: number }): Promise<HelplineRecord[]>;
}
