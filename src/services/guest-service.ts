import crypto from "node:crypto";
import {
  GuestNotFoundError,
  ScopeViolationError,
  ValidationError,
  VenueNotFoundError,
} from "@/domain/errors";
import { validateGuestTransition } from "@/domain/guest-status";
import type { Actor, Guest, GuestStatus } from "@/domain/types";
import { enforceScope, issueActorToken } from "@/guards";
import type { Repositories } from "@/ports/repositories";

export interface CheckInResult {
  guest: Guest;
  token: string;
}

/**
 * FR-01 (Guest check-in & identity) & FR-08 (Guest status & soft removal).
 */
export class GuestService {
  constructor(private readonly repos: Repositories) {}

  async checkIn(params: {
    venueId: string;
    name: string;
    roomCode: string;
    mobilityFlag?: boolean;
    qrCode?: string | null;
  }): Promise<CheckInResult> {
    const venue = await this.repos.venues.findById(params.venueId);
    if (!venue) throw new VenueNotFoundError(`Venue '${params.venueId}' not found`);

    const name = params.name.trim();
    const roomCode = params.roomCode.trim();
    if (!name || !roomCode) {
      throw new ValidationError("Guest name and roomCode are required");
    }

    const { nodes } = await this.repos.graph.getVenueGraph(params.venueId);
    const roomNode = nodes.find((n) => n.code === roomCode);
    if (!roomNode) {
      throw new ScopeViolationError(
        `Room '${roomCode}' does not belong to venue '${params.venueId}'`,
      );
    }

    if (params.qrCode) {
      const existing = await this.repos.guests.findByQr(params.venueId, params.qrCode);
      if (existing) {
        const token = issueActorToken({
          role: "GUEST",
          actorId: existing.id,
          venueId: params.venueId,
          guestId: existing.id,
        });
        return { guest: existing, token };
      }
    }

    const now = new Date();
    const guestId = `G-${crypto.randomUUID().slice(0, 8)}`;
    const guest = await this.repos.withTransaction(async (tx) => {
      const created = await tx.guests.create({
        id: guestId,
        venueId: params.venueId,
        qrCode: params.qrCode ?? null,
        name,
        roomCode,
        floor: roomNode.floor,
        mobilityFlag: Boolean(params.mobilityFlag),
        status: "CHECKED_IN",
        checkedInAt: now,
        updatedAt: now,
      });

      const active = await tx.incidents.findActiveByVenue(params.venueId);
      await tx.audit.append({
        id: `EVT-${crypto.randomUUID()}`,
        venueId: params.venueId,
        incidentId: active?.id ?? null,
        eventType: "GUEST_CHECKED_IN",
        actorType: "SYSTEM",
        actorId: "kiosk",
        payloadJson: { guestId: created.id, roomCode, mobilityFlag: created.mobilityFlag },
        createdAt: now,
      });
      return created;
    });

    const token = issueActorToken({
      role: "GUEST",
      actorId: guest.id,
      venueId: params.venueId,
      guestId: guest.id,
    });
    return { guest, token };
  }

  async listRoster(actor: Actor, venueId: string): Promise<Guest[]> {
    await enforceScope({
      actor,
      allowedRoles: ["STAFF", "AGENT", "SYSTEM"],
      venueId,
      repos: this.repos,
    });
    return this.repos.guests.listByVenue(venueId);
  }

  async getGuest(actor: Actor, venueId: string, guestId: string): Promise<Guest> {
    await enforceScope({
      actor,
      allowedRoles: ["GUEST", "STAFF", "SYSTEM"],
      venueId,
      repos: this.repos,
      guestId,
    });
    const guest = await this.repos.guests.findById(venueId, guestId);
    if (!guest) throw new GuestNotFoundError(`Guest '${guestId}' not found`);
    return guest;
  }

  async updateStatus(
    actor: Actor,
    venueId: string,
    guestId: string,
    nextStatus: GuestStatus,
  ): Promise<Guest> {
    await enforceScope({
      actor,
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId,
      repos: this.repos,
    });

    const guest = await this.repos.guests.findById(venueId, guestId);
    if (!guest) throw new GuestNotFoundError(`Guest '${guestId}' not found`);

    validateGuestTransition(guest.status, nextStatus);
    if (guest.status === nextStatus) {
      return guest; // BV-68: repeat same status is idempotent with no duplicate event
    }

    const now = new Date();
    return this.repos.withTransaction(async (tx) => {
      const updated = await tx.guests.updateStatus(venueId, guestId, nextStatus);
      if (!updated) throw new GuestNotFoundError(`Guest '${guestId}' not found`);
      const active = await tx.incidents.findActiveByVenue(venueId);
      await tx.audit.append({
        id: `EVT-${crypto.randomUUID()}`,
        venueId,
        incidentId: active?.id ?? null,
        eventType: nextStatus === "REMOVED" ? "GUEST_REMOVED" : "GUEST_STATUS_UPDATED",
        actorType: actor.role,
        actorId: actor.id,
        payloadJson: { guestId, from: guest.status, to: nextStatus },
        createdAt: now,
      });
      return updated;
    });
  }
}
