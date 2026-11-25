import { LIMITS } from "@/domain/types";
import {
  TranscriptionProvider,
  TranscriptionProviderInput,
  TranscriptionProviderResult,
} from "@/ports/providers";

export class AssemblyAITranscriptionAdapter implements TranscriptionProvider {
  public readonly name = "assemblyai";
  private readonly apiKey: string;

  constructor(apiKey?: string) {
    this.apiKey = apiKey ?? process.env.ASSEMBLYAI_API_KEY ?? "";
  }

  async transcribe(
    input: TranscriptionProviderInput
  ): Promise<TranscriptionProviderResult> {
    if (!this.apiKey) {
      throw new Error("ASSEMBLYAI_API_KEY is not configured");
    }

    const timeoutMs = input.timeoutMs ?? LIMITS.TRIAGE_PROVIDER_TIMEOUT_MS;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const submitRes = await fetch("https://api.assemblyai.com/v2/transcript", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          authorization: this.apiKey,
        },
        body: JSON.stringify({
          audio_url: input.audioRef,
          language_detection: true,
        }),
        signal: controller.signal,
      });

      if (!submitRes.ok) {
        throw new Error(`AssemblyAI submit failed with HTTP ${submitRes.status}`);
      }

      const submitted = (await submitRes.json()) as { id: string };
      const deadline = Date.now() + timeoutMs;

      while (Date.now() < deadline) {
        const pollRes = await fetch(
          `https://api.assemblyai.com/v2/transcript/${submitted.id}`,
          {
            headers: { authorization: this.apiKey },
            signal: controller.signal,
          }
        );
        if (!pollRes.ok) {
          throw new Error(`AssemblyAI poll failed with HTTP ${pollRes.status}`);
        }
        const pollData = (await pollRes.json()) as {
          status: string;
          text?: string;
          language_code?: string;
          error?: string;
        };
        if (pollData.status === "completed") {
          return {
            transcript: pollData.text ?? "",
            language: pollData.language_code?.toUpperCase(),
          };
        }
        if (pollData.status === "error") {
          throw new Error(pollData.error ?? "AssemblyAI transcription error");
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }

      throw new Error("AssemblyAI transcription timed out");
    } finally {
      clearTimeout(timer);
    }
  }
}
