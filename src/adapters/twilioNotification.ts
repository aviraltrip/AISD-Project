import {
  NotificationProvider,
  NotificationSendInput,
  NotificationSendResult,
} from "@/ports/providers";

export class TwilioNotificationAdapter implements NotificationProvider {
  public readonly name = "twilio";
  private readonly accountSid: string;
  private readonly authToken: string;
  private readonly fromNumber: string;

  constructor(config?: {
    accountSid?: string;
    authToken?: string;
    fromNumber?: string;
  }) {
    this.accountSid = config?.accountSid ?? process.env.TWILIO_ACCOUNT_SID ?? "";
    this.authToken = config?.authToken ?? process.env.TWILIO_AUTH_TOKEN ?? "";
    this.fromNumber = config?.fromNumber ?? process.env.TWILIO_FROM_NUMBER ?? "";
  }

  async send(input: NotificationSendInput): Promise<NotificationSendResult> {
    if (!this.accountSid || !this.authToken || !this.fromNumber) {
      throw new Error("Twilio credentials are not configured");
    }

    const isVoice = input.channel.toUpperCase() === "VOICE";
    const endpoint = isVoice
      ? `https://api.twilio.com/2010-04-01/Accounts/${this.accountSid}/Calls.json`
      : `https://api.twilio.com/2010-04-01/Accounts/${this.accountSid}/Messages.json`;

    const params = new URLSearchParams();
    params.set("To", input.contact);
    params.set("From", this.fromNumber);
    if (isVoice) {
      params.set(
        "Twiml",
        `<Response><Say>${input.message.replace(/[<>&]/g, "")}</Say></Response>`
      );
    } else {
      params.set("Body", input.message);
    }

    const auth = Buffer.from(`${this.accountSid}:${this.authToken}`).toString(
      "base64"
    );

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": input.dispatchKey,
      },
      body: params.toString(),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      throw new Error(`Twilio returned HTTP ${response.status}`);
    }

    const payload = (await response.json()) as { sid?: string };
    return {
      externalId: payload.sid ?? input.dispatchKey,
    };
  }
}
