import { IncidentType } from "@/domain/types";

export interface TriageProviderInput {
  text: string;
  languageHint?: string;
  timeoutMs?: number;
}

export interface TriageProviderResult {
  severity: number;
  category: IncidentType;
  language: string;
  summary?: string;
}

export interface TriageProvider {
  readonly name: string;
  triage(input: TriageProviderInput): Promise<TriageProviderResult>;
}

export interface TranscriptionProviderInput {
  audioRef: string;
  timeoutMs?: number;
}

export interface TranscriptionProviderResult {
  transcript: string;
  language?: string;
}

export interface TranscriptionProvider {
  readonly name: string;
  transcribe(input: TranscriptionProviderInput): Promise<TranscriptionProviderResult>;
}

export interface NotificationSendInput {
  channel: string;
  contact: string;
  message: string;
  dispatchKey: string;
}

export interface NotificationSendResult {
  externalId: string;
}

export interface NotificationProvider {
  readonly name: string;
  send(input: NotificationSendInput): Promise<NotificationSendResult>;
}

export interface HelplineInfo {
  name: string;
  type: "HOSPITAL" | "POLICE" | "FIRE_STATION" | "EMERGENCY";
  phone?: string;
  latitude?: number;
  longitude?: number;
}

export interface HelplineLocator {
  readonly name: string;
  findNearby(input: {
    latitude: number;
    longitude: number;
    radiusMeters?: number;
  }): Promise<HelplineInfo[]>;
}
