import { describe, expect, it } from "vitest";
import {
  DispatchDeliveryError,
  IncidentNotActiveError,
  InvalidStatusTransitionError,
  ScopeViolationError,
  ValidationError,
} from "@/domain/errors";
import { createResponderToken, createTestHarness } from "./helpers/testHarness";

describe("FR-04 Incident Lifecycle & FR-05 Responder Dispatch (RR-41 to RR-67)", () => {
  it("RR-41 to RR-43: enforces strictly one ACTIVE incident per venue even under concurrent raises", async () => {
    const h = createTestHarness({ seedActiveIncident: false });
    const [r1, r2, r3] = await Promise.all([
      h.incidentService.raiseAlarm(h.staffV1, {
        venueId: "V-1",
        type: "FIRE",
        severity: 4,
      }),
      h.incidentService.raiseAlarm(h.staffV1, {
        venueId: "V-1",
        type: "MEDICAL",
        severity: 5,
      }),
      h.incidentService.raiseAlarm(h.staffV1, {
        venueId: "V-1",
        type: "SECURITY",
        severity: 3,
      }),
    ]);

    const activeCount = Array.from(h.store.incidents.values()).filter(
      (i) => i.venueId === "V-1" && i.status === "ACTIVE"
    ).length;
    expect(activeCount).toBe(1);
    expect(new Set([r1.incident.id, r2.incident.id, r3.incident.id]).size).toBe(
      1
    );
  });

  it("RR-44 to RR-51: escalate, validate severity, close, reject closed actions, and allow new incident after close", async () => {
    const h = createTestHarness();
    await expect(
      h.incidentService.raiseAlarm(h.staffV1, {
        venueId: "V-1",
        type: "FIRE",
        severity: 6,
      })
    ).rejects.toThrow(ValidationError);

    const escalated = await h.incidentService.escalateIncident(h.staffV1, {
      venueId: "V-1",
      incidentId: "INC-1",
      severity: 5,
    });
    expect(escalated.severity).toBe(5);

    const closed = await h.incidentService.closeIncident(h.staffV1, {
      venueId: "V-1",
      incidentId: "INC-1",
    });
    expect(closed.status).toBe("CLOSED");

    await expect(
      h.dispatchService.dispatchForIncident(h.staffV1, {
        venueId: "V-1",
        incidentId: "INC-1",
      })
    ).rejects.toThrow(IncidentNotActiveError);

    const reopened = await h.incidentService.raiseAlarm(h.staffV1, {
      venueId: "V-1",
      type: "MEDICAL",
      severity: 4,
    });
    expect(reopened.created).toBe(true);
    expect(reopened.incident.id).not.toBe("INC-1");
  });

  it("RR-52 to RR-57: idempotent dispatch ledger, bounded retries (max 3), and failure handling", async () => {
    const h = createTestHarness();
    const orders1 = await h.dispatchService.dispatchForIncident(h.staffV1, {
      venueId: "V-1",
      incidentId: "INC-1",
    });
    const orders2 = await h.dispatchService.dispatchForIncident(h.staffV1, {
      venueId: "V-1",
      incidentId: "INC-1",
    });
    expect(orders1.length).toBe(1);
    expect(orders1[0].status).toBe("SENT");
    expect(orders1[0].attempts).toBe(1);
    expect(orders2[0].id).toBe(orders1[0].id);

    const hRetry = createTestHarness();
    let callCount = 0;
    hRetry.setNotifyMock({
      name: "flaky-twilio",
      async send({ dispatchKey }) {
        callCount += 1;
        if (callCount < 3) throw new Error("Transient 503");
        return { externalId: dispatchKey };
      },
    });
    const retried = await hRetry.dispatchService.dispatchForIncident(
      hRetry.staffV1,
      { venueId: "V-1", incidentId: "INC-1" }
    );
    expect(retried[0].status).toBe("SENT");
    expect(retried[0].attempts).toBe(3);

    const hFail = createTestHarness();
    let failCalls = 0;
    hFail.setNotifyMock({
      name: "dead-twilio",
      async send() {
        failCalls += 1;
        throw new Error("Twilio down");
      },
    });
    await expect(
      hFail.dispatchService.dispatchForIncident(hFail.staffV1, {
        venueId: "V-1",
        incidentId: "INC-1",
      })
    ).rejects.toThrow(DispatchDeliveryError);
    expect(failCalls).toBe(3);
    const storedFailed = Array.from(hFail.store.dispatches.values())[0];
    expect(storedFailed.status).toBe("FAILED");
    expect(storedFailed.attempts).toBe(3);
  });

  it("RR-59 to RR-63: validates E.164 contact, responder ack, and blocks invalid status jumps", async () => {
    const h = createTestHarness();
    h.store.policies.get("V-1:FIRE")!.responderContacts.fire = "98765";
    await expect(
      h.dispatchService.dispatchForIncident(h.staffV1, {
        venueId: "V-1",
        incidentId: "INC-1",
      })
    ).rejects.toThrow(DispatchDeliveryError);

    const h2 = createTestHarness();
    const [order] = await h2.dispatchService.dispatchForIncident(h2.staffV1, {
      venueId: "V-1",
      incidentId: "INC-1",
    });

    const responderToken = createResponderToken("R-1", "V-1", "INC-1");
    expect(responderToken.length).toBeGreaterThan(10);

    const acked = await h2.dispatchService.acknowledgeOrder(
      { role: "RESPONDER", id: "R-1", venueId: "V-1", incidentId: "INC-1" },
      { venueId: "V-1", incidentId: "INC-1", orderId: order.id }
    );
    expect(acked.status).toBe("ACKED");

    await expect(
      h2.dispatchService.acknowledgeOrder(
        { role: "RESPONDER", id: "R-2", venueId: "V-1", incidentId: "INC-999" },
        { venueId: "V-1", incidentId: "INC-1", orderId: order.id }
      )
    ).rejects.toThrow(ScopeViolationError);

    const failedOrder = Array.from(h.store.dispatches.values())[0];
    await expect(
      h.dispatchService.acknowledgeOrder(h.staffV1, {
        venueId: "V-1",
        incidentId: "INC-1",
        orderId: failedOrder.id,
      })
    ).rejects.toThrow(InvalidStatusTransitionError);
  });
});
