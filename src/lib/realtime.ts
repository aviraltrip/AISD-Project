import { EventEmitter } from "node:events";

const emitter = new EventEmitter();
emitter.setMaxListeners(100);

export interface RealtimeMessage {
  venueId: string;
  event: string;
  data: Record<string, unknown>;
  timestamp: string;
}

export function publishVenueEvent(venueId: string, event: string, data: Record<string, unknown>): void {
  const msg: RealtimeMessage = {
    venueId,
    event,
    data,
    timestamp: new Date().toISOString(),
  };
  emitter.emit(`venue:${venueId}`, msg);
}

export function subscribeVenueEvents(
  venueId: string,
  listener: (msg: RealtimeMessage) => void,
): () => void {
  const channel = `venue:${venueId}`;
  emitter.on(channel, listener);
  return () => emitter.off(channel, listener);
}
