import crypto from "crypto";
import {
  buildDispatchKey,
  isValidE164Phone,
  selectDispatchesFromPolicy,
  validateDispatchStatusTransition,
} from "@/domain/dispatchPolicy";
import {
  DispatchDeliveryError,
  IncidentNotActiveError,
  IncidentNotFoundError,
  ValidationError,
} from "@/domain/errors";
import { Actor, DispatchOrder, LIMITS } from "@/domain/types";
import { enforceScope } from "@/guards/scopeGuard";
import { NotificationProvider } from "@/ports/providers";
import { Repositories } from "@/ports/repositories";

export class DispatchService {
  constructor(
    private readonly repos: Repositories,
    private readonly notificationProvider: NotificationProvider | null
  ) {}

  async dispatchForIncident(
    actor: Actor,
    input: {
      venueId: string;
      incidentId: string;
      responderTypes?: string[];
      forceManual?: boolean;
    }
  ): Promise<DispatchOrder[]> {
    await enforceScope(
      actor,
      {
        allowedRoles: ["STAFF", "SYSTEM", "POLICY"],
        venueId: input.venueId,
        incidentId: input.incidentId,
      },
      this.repos
    );

    const incident = await this.repos.incidents.findById(
      input.venueId,
      input.incidentId
    );
    if (!incident) {
      throw new IncidentNotFoundError(`Incident '${input.incidentId}' not found`);
    }
    if (incident.status !== "ACTIVE") {
      throw new IncidentNotActiveError("Cannot dispatch for a closed incident");
    }

    const policy = await this.repos.venues.getPolicy(
      input.venueId,
      incident.type
    );

    let planned =
      policy && !input.responderTypes
        ? selectDispatchesFromPolicy(
            incident.id,
            input.forceManual ? LIMITS.MAX_SEVERITY : incident.severity,
            policy
          )
        : [];

    if (input.responderTypes && input.responderTypes.length > 0) {
      const channels = policy?.channels.length ? policy.channels : ["SMS"];
      planned = [];
      for (const responderType of input.responderTypes) {
        const contact = policy?.responderContacts[responderType] ?? "";
        for (const channel of channels) {
          planned.push({
            responderType,
            channel,
            contact,
            dispatchKey: buildDispatchKey(incident.id, responderType, channel),
          });
        }
      }
    }

    if (planned.length === 0) {
      return [];
    }

    const orders: DispatchOrder[] = [];

    for (const item of planned) {
      const { order, created } = await this.repos.uow.runInTransaction(
        async (ctx) => {
          const result = await this.repos.dispatches.createOrGet(
            {
              id: `dsp-${crypto.randomUUID()}`,
              venueId: input.venueId,
              incidentId: incident.id,
              responderType: item.responderType,
              channel: item.channel,
              contact: item.contact,
              dispatchKey: item.dispatchKey,
            },
            ctx
          );

          if (result.created) {
            await this.repos.audit.appendEvent(
              {
                id: `evt-${crypto.randomUUID()}`,
                venueId: input.venueId,
                incidentId: incident.id,
                eventType: "DISPATCH_QUEUED",
                actorType: actor.role,
                actorId: actor.id,
                payload: {
                  orderId: result.order.id,
                  responderType: result.order.responderType,
                  channel: result.order.channel,
                  dispatchKey: result.order.dispatchKey,
                },
              },
              ctx
            );
          }

          return result;
        }
      );

      if (!created && order.status !== "QUEUED") {
        orders.push(order);
        continue;
      }

      const delivered = await this.deliverOrder(actor, order, incident.type, incident.severity);
      orders.push(delivered);
    }

    return orders;
  }

  private async deliverOrder(
    actor: Actor,
    order: DispatchOrder,
    incidentType: string,
    severity: number
  ): Promise<DispatchOrder> {
    if (!order.contact || !isValidE164Phone(order.contact)) {
      const failed = await this.repos.uow.runInTransaction(async (ctx) => {
        const updated = await this.repos.dispatches.updateDelivery(
          order.venueId,
          order.id,
          {
            status: "FAILED",
            attempts: order.attempts,
            lastError: "Missing or invalid responder contact",
          },
          ctx
        );
        await this.repos.audit.appendEvent(
          {
            id: `evt-${crypto.randomUUID()}`,
            venueId: order.venueId,
            incidentId: order.incidentId,
            eventType: "DISPATCH_FAILED",
            actorType: actor.role,
            actorId: actor.id,
            payload: {
              orderId: order.id,
              reason: "Missing or invalid responder contact",
            },
          },
          ctx
        );
        return updated;
      });
      throw new DispatchDeliveryError(
        `Dispatch failed for ${failed.responderType}: invalid or missing contact`
      );
    }

    if (!this.notificationProvider) {
      const failed = await this.repos.uow.runInTransaction(async (ctx) => {
        const updated = await this.repos.dispatches.updateDelivery(
          order.venueId,
          order.id,
          {
            status: "FAILED",
            attempts: order.attempts,
            lastError: "Notification provider unavailable",
          },
          ctx
        );
        await this.repos.audit.appendEvent(
          {
            id: `evt-${crypto.randomUUID()}`,
            venueId: order.venueId,
            incidentId: order.incidentId,
            eventType: "DISPATCH_FAILED",
            actorType: actor.role,
            actorId: actor.id,
            payload: {
              orderId: order.id,
              reason: "Notification provider unavailable",
            },
          },
          ctx
        );
        return updated;
      });
      throw new DispatchDeliveryError(
        `Dispatch failed for ${failed.responderType}: provider unavailable`
      );
    }

    let attempts = order.attempts;
    let lastError = "";

    while (attempts < LIMITS.MAX_DISPATCH_ATTEMPTS) {
      attempts += 1;
      try {
        await this.notificationProvider.send({
          channel: order.channel,
          contact: order.contact,
          message: `ResQRoute ALERT: ${incidentType} incident (severity ${severity}/5) at venue ${order.venueId}.`,
          dispatchKey: order.dispatchKey,
        });

        return await this.repos.uow.runInTransaction(async (ctx) => {
          const updated = await this.repos.dispatches.updateDelivery(
            order.venueId,
            order.id,
            {
              status: "SENT",
              attempts,
              lastError: null,
            },
            ctx
          );
          await this.repos.audit.appendEvent(
            {
              id: `evt-${crypto.randomUUID()}`,
              venueId: order.venueId,
              incidentId: order.incidentId,
              eventType: "DISPATCH_SENT",
              actorType: actor.role,
              actorId: actor.id,
              payload: {
                orderId: updated.id,
                responderType: updated.responderType,
                attempts,
              },
            },
            ctx
          );
          return updated;
        });
      } catch (error) {
        lastError = error instanceof Error ? error.message : "Delivery error";
      }
    }

    await this.repos.uow.runInTransaction(async (ctx) => {
      await this.repos.dispatches.updateDelivery(
        order.venueId,
        order.id,
        {
          status: "FAILED",
          attempts,
          lastError,
        },
        ctx
      );
      await this.repos.audit.appendEvent(
        {
          id: `evt-${crypto.randomUUID()}`,
          venueId: order.venueId,
          incidentId: order.incidentId,
          eventType: "DISPATCH_FAILED",
          actorType: actor.role,
          actorId: actor.id,
          payload: {
            orderId: order.id,
            responderType: order.responderType,
            attempts,
            reason: lastError,
          },
        },
        ctx
      );
    });

    throw new DispatchDeliveryError(
      `Dispatch failed after ${attempts} attempts for ${order.responderType}: ${lastError}`
    );
  }

  async acknowledgeOrder(
    actor: Actor,
    input: { venueId: string; incidentId: string; orderId: string }
  ): Promise<DispatchOrder> {
    await enforceScope(
      actor,
      {
        allowedRoles: ["RESPONDER", "STAFF"],
        venueId: input.venueId,
        incidentId: input.incidentId,
      },
      this.repos
    );

    return this.repos.uow.runInTransaction(async (ctx) => {
      const order = await this.repos.dispatches.findById(
        input.venueId,
        input.orderId,
        ctx
      );
      if (!order || order.incidentId !== input.incidentId) {
        throw new ValidationError(`Dispatch order '${input.orderId}' not found`);
      }

      validateDispatchStatusTransition(order.status, "ACKED");
      if (order.status === "ACKED") {
        return order;
      }

      const updated = await this.repos.dispatches.updateDelivery(
        input.venueId,
        order.id,
        {
          status: "ACKED",
          attempts: order.attempts,
          ackedBy: actor.id,
          ackedAt: new Date(),
        },
        ctx
      );

      await this.repos.audit.appendEvent(
        {
          id: `evt-${crypto.randomUUID()}`,
          venueId: input.venueId,
          incidentId: input.incidentId,
          eventType: "DISPATCH_ACKED",
          actorType: actor.role,
          actorId: actor.id,
          payload: {
            orderId: updated.id,
            responderType: updated.responderType,
          },
        },
        ctx
      );

      return updated;
    });
  }

  async listOrders(
    actor: Actor,
    venueId: string,
    incidentId: string
  ): Promise<DispatchOrder[]> {
    await enforceScope(
      actor,
      {
        allowedRoles: ["RESPONDER", "STAFF", "SYSTEM"],
        venueId,
        incidentId,
      },
      this.repos
    );
    return this.repos.dispatches.listByIncident(venueId, incidentId);
  }
}
