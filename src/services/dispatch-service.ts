import crypto from "node:crypto";
import {
  buildDispatchKey,
  MAX_DISPATCH_ATTEMPTS,
  selectRespondersForIncident,
  validateDispatchTransition,
  validateResponderContact,
} from "@/domain/dispatch-policy";
import {
  DispatchDeliveryError,
  IncidentNotActiveError,
  IncidentNotFoundError,
} from "@/domain/errors";
import type { Actor, DispatchOrder } from "@/domain/types";
import { enforceScope } from "@/guards";
import type { NotificationProvider } from "@/ports/providers";
import type { Repositories } from "@/ports/repositories";

/**
 * FR-05 / ADR-002: Policy-driven responder selection, unique dispatch_key ledger,
 * bounded retries (max 3), and responder-scoped acknowledgement.
 */
export class DispatchService {
  constructor(
    private readonly repos: Repositories,
    private readonly notificationProvider?: NotificationProvider | null,
  ) {}

  async dispatchForIncident(params: {
    actor: Actor;
    venueId: string;
    incidentId: string;
    responderTypesOverride?: string[];
    forceManual?: boolean;
  }): Promise<DispatchOrder[]> {
    await enforceScope({
      actor: params.actor,
      allowedRoles: ["STAFF", "SYSTEM"],
      venueId: params.venueId,
      repos: this.repos,
      incidentId: params.incidentId,
    });

    const incident = await this.repos.incidents.findById(params.venueId, params.incidentId);
    if (!incident) throw new IncidentNotFoundError(`Incident '${params.incidentId}' not found`);
    if (incident.status !== "ACTIVE") {
      throw new IncidentNotActiveError("Cannot dispatch responders for a CLOSED incident");
    }

    const policy = await this.repos.venues.getPolicy(params.venueId, incident.type);
    const responders =
      params.responderTypesOverride ??
      (params.forceManual
        ? policy?.responderTypes ?? ["fire"]
        : selectRespondersForIncident(policy, incident.severity));

    if (responders.length === 0) {
      return [];
    }

    const channels = policy?.channels ?? ["SMS"];
    const contacts = policy?.responderContacts ?? {};
    const orders: DispatchOrder[] = [];

    for (const responderType of responders) {
      for (const channel of channels) {
        const dispatchKey = buildDispatchKey(incident.id, responderType, channel);
        const rawContact = contacts[responderType] ?? "";

        const { order, created } = await this.repos.withTransaction(async (tx) => {
          const res = await tx.dispatch.createOrGet({
            id: `DSP-${crypto.randomUUID().slice(0, 8)}`,
            venueId: params.venueId,
            incidentId: incident.id,
            responderType,
            channel,
            contact: rawContact,
            dispatchKey,
            status: "QUEUED",
            attempts: 0,
            lastError: null,
            ackedBy: null,
            ackedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          });
          if (res.created) {
            await tx.audit.append({
              id: `EVT-${crypto.randomUUID()}`,
              venueId: params.venueId,
              incidentId: incident.id,
              eventType: "DISPATCH_QUEUED",
              actorType: params.actor.role,
              actorId: params.actor.id,
              payloadJson: { orderId: res.order.id, responderType, channel, dispatchKey },
              createdAt: new Date(),
            });
          }
          return res;
        });

        if (!created && (order.status === "SENT" || order.status === "ACKED")) {
          orders.push(order);
          continue;
        }

        // Validate contact before calling provider (EP-5G / RR-59 / RR-60)
        try {
          validateResponderContact(rawContact);
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Invalid or missing responder contact";
          await this.repos.withTransaction(async (tx) => {
            await tx.dispatch.updateDelivery({
              venueId: params.venueId,
              orderId: order.id,
              status: "FAILED",
              attempts: order.attempts,
              lastError: msg,
            });
            await tx.audit.append({
              id: `EVT-${crypto.randomUUID()}`,
              venueId: params.venueId,
              incidentId: incident.id,
              eventType: "DISPATCH_FAILED",
              actorType: "SYSTEM",
              actorId: "dispatch-service",
              payloadJson: { orderId: order.id, error: msg },
              createdAt: new Date(),
            });
          });
          throw new DispatchDeliveryError(msg);
        }

        // Bounded retries up to MAX_DISPATCH_ATTEMPTS (3)
        let attempts = order.attempts;
        let lastErr: string | null = null;
        let sent = false;

        while (attempts < MAX_DISPATCH_ATTEMPTS) {
          attempts += 1;
          try {
            if (!this.notificationProvider) {
              throw new DispatchDeliveryError("Notification provider unavailable");
            }
            await this.notificationProvider.send({
              channel,
              contact: rawContact,
              message: `Incident ${incident.id} (${incident.type}, severity ${incident.severity}) requires ${responderType} response.`,
              dispatchKey,
            });
            sent = true;
            break;
          } catch (err) {
            lastErr = err instanceof Error ? err.message : "Provider delivery failed";
          }
        }

        if (sent) {
          validateDispatchTransition(order.status, "SENT");
          const updated = await this.repos.withTransaction(async (tx) => {
            const u = await tx.dispatch.updateDelivery({
              venueId: params.venueId,
              orderId: order.id,
              status: "SENT",
              attempts,
              lastError: null,
            });
            await tx.audit.append({
              id: `EVT-${crypto.randomUUID()}`,
              venueId: params.venueId,
              incidentId: incident.id,
              eventType: "DISPATCH_SENT",
              actorType: "SYSTEM",
              actorId: "dispatch-service",
              payloadJson: { orderId: order.id, attempts, dispatchKey },
              createdAt: new Date(),
            });
            return u!;
          });
          orders.push(updated);
        } else {
          validateDispatchTransition(order.status, "FAILED");
          await this.repos.withTransaction(async (tx) => {
            await tx.dispatch.updateDelivery({
              venueId: params.venueId,
              orderId: order.id,
              status: "FAILED",
              attempts,
              lastError: lastErr,
            });
            await tx.audit.append({
              id: `EVT-${crypto.randomUUID()}`,
              venueId: params.venueId,
              incidentId: incident.id,
              eventType: "DISPATCH_FAILED",
              actorType: "SYSTEM",
              actorId: "dispatch-service",
              payloadJson: { orderId: order.id, attempts, error: lastErr },
              createdAt: new Date(),
            });
          });
          throw new DispatchDeliveryError(
            `Dispatch failed after ${attempts} attempts: ${lastErr ?? "unknown error"}`,
          );
        }
      }
    }

    return orders;
  }

  async acknowledgeOrder(params: {
    actor: Actor;
    venueId: string;
    incidentId: string;
    orderId: string;
  }): Promise<DispatchOrder> {
    await enforceScope({
      actor: params.actor,
      allowedRoles: ["RESPONDER", "SYSTEM"],
      venueId: params.venueId,
      repos: this.repos,
      incidentId: params.incidentId,
    });

    const order = await this.repos.dispatch.findById(params.venueId, params.orderId);
    if (!order || order.incidentId !== params.incidentId) {
      throw new IncidentNotFoundError(`Dispatch order '${params.orderId}' not found`);
    }

    validateDispatchTransition(order.status, "ACKED");
    if (order.status === "ACKED") return order;

    const now = new Date();
    return this.repos.withTransaction(async (tx) => {
      const updated = await tx.dispatch.updateDelivery({
        venueId: params.venueId,
        orderId: order.id,
        status: "ACKED",
        attempts: order.attempts,
        lastError: order.lastError,
        ackedBy: params.actor.id,
        ackedAt: now,
      });
      await tx.audit.append({
        id: `EVT-${crypto.randomUUID()}`,
        venueId: params.venueId,
        incidentId: params.incidentId,
        eventType: "DISPATCH_ACKED",
        actorType: params.actor.role,
        actorId: params.actor.id,
        payloadJson: { orderId: order.id, ackedBy: params.actor.id },
        createdAt: now,
      });
      return updated!;
    });
  }

  async listOrders(actor: Actor, venueId: string, incidentId: string): Promise<DispatchOrder[]> {
    await enforceScope({
      actor,
      allowedRoles: ["STAFF", "RESPONDER", "SYSTEM"],
      venueId,
      repos: this.repos,
      incidentId,
    });
    return this.repos.dispatch.listByIncident(venueId, incidentId);
  }
}
