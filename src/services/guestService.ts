import crypto from "crypto";
import {
  GuestNotFoundError,
  ScopeViolationError,
  ValidationError,
  VenueNotFoundError,
} from "@/domain/errors";
import { validateGuestStatusTransition } from "@/domain/guestStatus";
import { Actor, DistressSignal, Guest, GuestStatus } from "@/domain/types";
import { enforceScope } from "@/guards/scopeGuard";
import { issueActorToken } from "@/guards/tokenAuth";
import { Repositories } from "@/ports/repositories";

export class GuestService {
  constructor(private readonly repos: Repositories) {}

  async checkIn(input: {
    venueId: string;
    name: string;
    roomCode: string;
    mobilityFlag?: boolean;
    qrCode?: string | null;
  }): Promise<{ guest: Guest; token: string }> {
    const name = input.name?.trim() ?? "";
    const roomCode = input.roomCode?.trim() ?? "";

    if (!name || !roomCode) {
      throw new ValidationError("Guest name and room code are required");
    }

    const venue = await this.repos.venues.findById(input.venueId);
    if (!venue) {
      throw new VenueNotFoundError(`Venue '${input.venueId}' not found`);
    }

    const roomNode = await this.repos.graph.findNodeByCode(
      input.venueId,
      roomCode
    );
    if (!roomNode) {
      throw new ScopeViolationError(
        `Room '${roomCode}' does not belong to venue '${input.venueId}'`
      );
    }

    if (input.qrCode) {
      const existing = await this.repos.guests.findByQrCode(
        input.venueId,
        input.qrCode
      );
      if (existing) {
        const token = issueActorToken({
          role: "GUEST",
          id: existing.id,
          venueId: existing.venueId,
          guestId: existing.id,
        });
        return { guest: existing, token };
      }
    }

    const guest = await this.repos.uow.runInTransaction(async (ctx) => {
      const created = await this.repos.guests.create(
        {
          id: `guest-${crypto.randomUUID()}`,
          venueId: input.venueId,
          qrCode: input.qrCode ?? null,
          name,
          roomCode: roomNode.code,
          floor: roomNode.floor,
          mobilityFlag: Boolean(input.mobilityFlag),
          status: "CHECKED_IN",
        },
        ctx
      );

      await this.repos.audit.appendEvent(
        {
          id: `evt-${crypto.randomUUID()}`,
          venueId: input.venueId,
          incidentId: null,
          eventType: "GUEST_CHECKED_IN",
          actorType: "GUEST",
          actorId: created.id,
          payload: {
            guestId: created.id,
            roomCode: created.roomCode,
            mobilityFlag: created.mobilityFlag,
          },
        },
        ctx
      );

      return created;
    });

    const token = issueActorToken({
      role: "GUEST",
      id: guest.id,
      venueId: guest.venueId,
      guestId: guest.id,
    });

    return { guest, token };
  }

  async updateStatus(
    actor: Actor,
    input: { venueId: string; guestId: string; status: GuestStatus }
  ): Promise<Guest> {
    await enforceScope(
      actor,
      { allowedRoles: ["STAFF", "SYSTEM"], venueId: input.venueId },
      this.repos
    );

    return this.repos.uow.runInTransaction(async (ctx) => {
      const guest = await this.repos.guests.findById(
        input.venueId,
        input.guestId,
        ctx
      );
      if (!guest) {
        throw new GuestNotFoundError(`Guest '${input.guestId}' not found`);
      }

      const outcome = validateGuestStatusTransition(guest.status, input.status);
      if (!outcome.changed) {
        return guest;
      }

      const updated = await this.repos.guests.updateStatus(
        input.venueId,
        guest.id,
        outcome.nextStatus,
        ctx
      );

      const activeIncident = await this.repos.incidents.findActiveByVenue(
        input.venueId,
        ctx
      );

      await this.repos.audit.appendEvent(
        {
          id: `evt-${crypto.randomUUID()}`,
          venueId: input.venueId,
          incidentId: activeIncident?.id ?? null,
          eventType: "GUEST_STATUS_CHANGED",
          actorType: actor.role,
          actorId: actor.id,
          payload: {
            guestId: guest.id,
            previousStatus: guest.status,
            nextStatus: outcome.nextStatus,
          },
        },
        ctx
      );

      return updated;
    });
  }

  async removeGuest(
    actor: Actor,
    input: { venueId: string; guestId: string }
  ): Promise<Guest> {
    return this.updateStatus(actor, {
      venueId: input.venueId,
      guestId: input.guestId,
      status: "REMOVED",
    });
  }

  async listRoster(actor: Actor, venueId: string): Promise<Guest[]> {
    await enforceScope(
      actor,
      { allowedRoles: ["STAFF", "SYSTEM"], venueId },
      this.repos
    );
    return this.repos.guests.listByVenue(venueId);
  }

  async getGuestState(
    actor: Actor,
    venueId: string,
    guestId: string
  ): Promise<{ guest: Guest; signals: DistressSignal[] }> {
    await enforceScope(
      actor,
      { allowedRoles: ["GUEST", "STAFF", "SYSTEM"], venueId, guestId },
      this.repos
    );

    const guest = await this.repos.guests.findById(venueId, guestId);
    if (!guest) {
      throw new GuestNotFoundError(`Guest '${guestId}' not found`);
    }

    const signals = await this.repos.signals.listByGuest(venueId, guestId);
    return { guest, signals };
  }
}
