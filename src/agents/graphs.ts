import crypto from "crypto";
import {
  Annotation,
  BaseCheckpointSaver,
  END,
  MemorySaver,
  START,
  StateGraph,
} from "@langchain/langgraph";
import { classifyByRules, detectLanguage, validateProviderTriageOutput } from "@/domain/triageRules";
import { Actor, DistressSignal, HazardTargetType, IncidentType, Proposal } from "@/domain/types";
import { TriageProvider } from "@/ports/providers";
import { Repositories } from "@/ports/repositories";
import { AgentToolkit } from "./tools";

export const PROMPT_VERSION = "v2.0.0";

const TriageGraphState = Annotation.Root({
  text: Annotation<string>,
  language: Annotation<string>,
  category: Annotation<IncidentType>,
  severity: Annotation<number>,
  confidence: Annotation<number>,
  degraded: Annotation<boolean>,
});

const ProposalGraphState = Annotation.Root({
  venueId: Annotation<string>,
  incidentId: Annotation<string>,
  agentRunId: Annotation<string>,
  signals: Annotation<DistressSignal[]>,
  rosterCount: Annotation<number>,
  candidatePayload: Annotation<Record<string, unknown> | null>,
  proposal: Annotation<Proposal | null>,
});

export class ResQRouteAgents {
  private readonly checkpointer: BaseCheckpointSaver;

  constructor(
    private readonly repos: Repositories,
    private readonly toolkit: AgentToolkit,
    private readonly triageProvider: TriageProvider | null,
    checkpointer?: BaseCheckpointSaver
  ) {
    this.checkpointer = checkpointer ?? new MemorySaver();
  }

  async runTriageGraph(input: {
    venueId: string;
    incidentId?: string | null;
    text: string;
  }): Promise<{
    severity: number;
    category: IncidentType;
    language: string;
    degraded: boolean;
    agentRunId: string;
  }> {
    const modelName =
      process.env.OPENROUTER_MODEL ?? "google/gemini-2.0-flash-001";
    const runId = `run-${crypto.randomUUID()}`;

    await this.repos.agentRuns.create({
      id: runId,
      venueId: input.venueId,
      incidentId: input.incidentId ?? null,
      graphName: "triage_graph",
      model: modelName,
      promptVersion: PROMPT_VERSION,
      inputs: { text: input.text },
    });

    const graph = new StateGraph(TriageGraphState)
      .addNode("translate", async (state) => ({
        language: detectLanguage(state.text),
      }))
      .addNode("classify", async (state) => {
        if (!this.triageProvider) {
          const fallback = classifyByRules("TEXT", state.text);
          return {
            category: fallback.category,
            severity: fallback.severity,
            confidence: 0.6,
            degraded: true,
          };
        }
        try {
          const raw = await this.triageProvider.triage({
            text: state.text,
            languageHint: state.language,
          });
          const validated = validateProviderTriageOutput(raw);
          if (!validated) {
            const fallback = classifyByRules("TEXT", state.text);
            return {
              category: fallback.category,
              severity: fallback.severity,
              confidence: 0.5,
              degraded: true,
            };
          }
          return {
            category: validated.category,
            severity: validated.severity,
            language: validated.language,
            confidence: 0.9,
            degraded: false,
          };
        } catch {
          const fallback = classifyByRules("TEXT", state.text);
          return {
            category: fallback.category,
            severity: fallback.severity,
            confidence: 0.5,
            degraded: true,
          };
        }
      })
      .addNode("review", async (state) => state)
      .addEdge(START, "translate")
      .addEdge("translate", "classify")
      .addEdge("classify", "review")
      .addEdge("review", END)
      .compile({ checkpointer: this.checkpointer });

    const finalState = await graph.invoke(
      {
        text: input.text,
        language: "EN",
        category: "GENERAL",
        severity: 2,
        confidence: 0.5,
        degraded: false,
      },
      { configurable: { thread_id: runId } }
    );

    await this.repos.agentRuns.complete(input.venueId, runId, {
      outputs: {
        severity: finalState.severity,
        category: finalState.category,
        language: finalState.language,
        degraded: finalState.degraded,
      },
      approvalOutcome: "AUTO_TRIAGE",
      completedAt: new Date(),
    });

    return {
      severity: finalState.severity,
      category: finalState.category,
      language: finalState.language,
      degraded: finalState.degraded,
      agentRunId: runId,
    };
  }

  async runHazardExtractionGraph(
    actor: Actor,
    input: {
      venueId: string;
      incidentId: string;
      targetType: HazardTargetType;
      targetId: string;
      hazardType: IncidentType;
      description?: string;
    }
  ): Promise<{ proposal: Proposal | null; agentRunId: string }> {
    const modelName =
      process.env.OPENROUTER_MODEL ?? "google/gemini-2.0-flash-001";
    const runId = `run-${crypto.randomUUID()}`;

    await this.repos.agentRuns.create({
      id: runId,
      venueId: input.venueId,
      incidentId: input.incidentId,
      graphName: "hazard_extraction_graph",
      model: modelName,
      promptVersion: PROMPT_VERSION,
      inputs: input,
    });

    const graph = new StateGraph(ProposalGraphState)
      .addNode("read_context", async (state) => {
        const roster = await this.toolkit.invokeTool(
          "read_roster",
          {
            actor,
            venueId: state.venueId,
            incidentId: state.incidentId,
            agentRunId: state.agentRunId,
          },
          { venueId: state.venueId }
        );
        return {
          rosterCount: Array.isArray(roster) ? roster.length : 0,
        };
      })
      .addNode("propose_hazard", async (state) => {
        const proposal = (await this.toolkit.invokeTool(
          "propose_hazard",
          {
            actor,
            venueId: state.venueId,
            incidentId: state.incidentId,
            agentRunId: state.agentRunId,
          },
          {
            targetType: input.targetType,
            targetId: input.targetId,
            hazardType: input.hazardType,
            description: input.description ?? "Extracted from distress signals",
          }
        )) as Proposal;
        return { proposal };
      })
      .addEdge(START, "read_context")
      .addEdge("read_context", "propose_hazard")
      .addEdge("propose_hazard", END)
      .compile({ checkpointer: this.checkpointer });

    try {
      const result = await graph.invoke(
        {
          venueId: input.venueId,
          incidentId: input.incidentId,
          agentRunId: runId,
          signals: [],
          rosterCount: 0,
          candidatePayload: null,
          proposal: null,
        },
        { configurable: { thread_id: runId } }
      );

      await this.repos.agentRuns.complete(input.venueId, runId, {
        outputs: { proposalId: result.proposal?.id ?? null },
        approvalOutcome: result.proposal?.status ?? "PENDING",
        completedAt: new Date(),
      });

      return { proposal: result.proposal, agentRunId: runId };
    } catch (error) {
      await this.repos.agentRuns.complete(input.venueId, runId, {
        error: error instanceof Error ? error.message : "Graph failed",
        approvalOutcome: "FAILED",
        completedAt: new Date(),
      });
      throw error;
    }
  }

  async runDispatchPlannerGraph(
    actor: Actor,
    input: {
      venueId: string;
      incidentId: string;
      responderTypes: string[];
      rationale?: string;
    }
  ): Promise<{ proposal: Proposal | null; agentRunId: string }> {
    const modelName =
      process.env.OPENROUTER_MODEL ?? "google/gemini-2.0-flash-001";
    const runId = `run-${crypto.randomUUID()}`;

    await this.repos.agentRuns.create({
      id: runId,
      venueId: input.venueId,
      incidentId: input.incidentId,
      graphName: "dispatch_planner_graph",
      model: modelName,
      promptVersion: PROMPT_VERSION,
      inputs: input,
    });

    const graph = new StateGraph(ProposalGraphState)
      .addNode("read_context", async (state) => {
        const roster = await this.toolkit.invokeTool(
          "read_roster",
          {
            actor,
            venueId: state.venueId,
            incidentId: state.incidentId,
            agentRunId: state.agentRunId,
          },
          { venueId: state.venueId }
        );
        return {
          rosterCount: Array.isArray(roster) ? roster.length : 0,
        };
      })
      .addNode("propose_dispatch", async (state) => {
        const proposal = (await this.toolkit.invokeTool(
          "propose_dispatch",
          {
            actor,
            venueId: state.venueId,
            incidentId: state.incidentId,
            agentRunId: state.agentRunId,
          },
          {
            responderTypes: input.responderTypes,
            rationale: input.rationale ?? "Planned from active incident severity",
          }
        )) as Proposal;
        return { proposal };
      })
      .addEdge(START, "read_context")
      .addEdge("read_context", "propose_dispatch")
      .addEdge("propose_dispatch", END)
      .compile({ checkpointer: this.checkpointer });

    try {
      const result = await graph.invoke(
        {
          venueId: input.venueId,
          incidentId: input.incidentId,
          agentRunId: runId,
          signals: [],
          rosterCount: 0,
          candidatePayload: null,
          proposal: null,
        },
        { configurable: { thread_id: runId } }
      );

      await this.repos.agentRuns.complete(input.venueId, runId, {
        outputs: { proposalId: result.proposal?.id ?? null },
        approvalOutcome: result.proposal?.status ?? "PENDING",
        completedAt: new Date(),
      });

      return { proposal: result.proposal, agentRunId: runId };
    } catch (error) {
      await this.repos.agentRuns.complete(input.venueId, runId, {
        error: error instanceof Error ? error.message : "Graph failed",
        approvalOutcome: "FAILED",
        completedAt: new Date(),
      });
      throw error;
    }
  }
}
