import crypto from "node:crypto";
import { Annotation, Command, END, MemorySaver, START, StateGraph } from "@langchain/langgraph";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { classifyByRules, detectLanguage, validateProviderTriageOutput } from "@/domain/triage-rules";
import type { Actor, IncidentType, Proposal } from "@/domain/types";
import type { TriageProvider } from "@/ports/providers";
import type { Repositories } from "@/ports/repositories";
import type { AgentToolkit } from "./tools";

export const PROMPT_VERSION = "v2.0.0-ts";

const TriageState = Annotation.Root({
  text: Annotation<string>,
  language: Annotation<string>,
  category: Annotation<IncidentType>,
  severity: Annotation<number>,
  degraded: Annotation<boolean>,
});

const ProposalState = Annotation.Root({
  venueId: Annotation<string>,
  incidentId: Annotation<string>,
  agentRunId: Annotation<string>,
  proposalType: Annotation<"HAZARD" | "DISPATCH">,
  rosterCount: Annotation<number>,
  signalSummaries: Annotation<string[]>,
  proposalId: Annotation<string | null>,
  proposalStatus: Annotation<string | null>,
  decisionApproved: Annotation<boolean | null>,
});

/**
 * FR-03 / FR-09 / ADR-005:
 * LangGraph.js agent orchestration inside Next.js with PostgreSQL checkpointing
 * and human-in-the-loop approval interrupts.
 */
export class ResQRouteAgents {
  readonly checkpointer: BaseCheckpointSaver;

  constructor(
    private readonly repos: Repositories,
    private readonly toolkit: AgentToolkit,
    private readonly triageProvider?: TriageProvider | null,
    checkpointer?: BaseCheckpointSaver,
  ) {
    this.checkpointer = checkpointer ?? new MemorySaver();
  }

  async runTriageGraph(params: {
    venueId: string;
    text: string;
    incidentId?: string | null;
  }): Promise<{ language: string; category: IncidentType; severity: number; degraded: boolean; runId: string }> {
    const runId = `RUN-${crypto.randomUUID().slice(0, 8)}`;
    const model = process.env.OPENROUTER_MODEL ?? "openai/gpt-4o-mini";

    await this.repos.agentRuns.create({
      id: runId,
      venueId: params.venueId,
      incidentId: params.incidentId ?? null,
      graphName: "triage_graph",
      model,
      promptVersion: PROMPT_VERSION,
      inputsJson: { text: params.text },
      outputsJson: null,
      approvalOutcome: null,
      error: null,
      createdAt: new Date(),
      completedAt: null,
    });

    const graph = new StateGraph(TriageState)
      .addNode("detect_lang", async (state) => ({
        language: detectLanguage(state.text),
      }))
      .addNode("classify", async (state) => {
        if (!this.triageProvider) {
          const fb = classifyByRules("TEXT", state.text);
          return { category: fb.category, severity: fb.severity, degraded: true };
        }
        try {
          const raw = await this.triageProvider.triage({
            text: state.text,
            languageHint: state.language,
          });
          const validated = validateProviderTriageOutput(raw);
          if (!validated) {
            const fb = classifyByRules("TEXT", state.text);
            return { category: fb.category, severity: fb.severity, degraded: true };
          }
          return {
            category: validated.category,
            severity: validated.severity,
            language: validated.language,
            degraded: false,
          };
        } catch {
          const fb = classifyByRules("TEXT", state.text);
          return { category: fb.category, severity: fb.severity, degraded: true };
        }
      })
      .addEdge(START, "detect_lang")
      .addEdge("detect_lang", "classify")
      .addEdge("classify", END)
      .compile();

    const out = await graph.invoke({
      text: params.text,
      language: "EN",
      category: "GENERAL",
      severity: 3,
      degraded: false,
    });

    await this.repos.agentRuns.complete({
      id: runId,
      outputsJson: {
        language: out.language,
        category: out.category,
        severity: out.severity,
        degraded: out.degraded,
      },
      approvalOutcome: "AUTO_TRIAGE",
      error: null,
      completedAt: new Date(),
    });

    return {
      language: out.language,
      category: out.category,
      severity: out.severity,
      degraded: out.degraded,
      runId,
    };
  }

  async startProposalGraph(params: {
    actor: Actor;
    venueId: string;
    incidentId: string;
    graphType: "HAZARD" | "DISPATCH";
    targetType?: "NODE" | "EDGE";
    targetId?: string;
    hazardType?: string;
    responderTypes?: string[];
  }): Promise<{ threadId: string; runId: string; proposal: Proposal; interrupted: boolean }> {
    const runId = `RUN-${crypto.randomUUID().slice(0, 8)}`;
    const threadId = `THR-${params.venueId}-${params.incidentId}-${runId}`;
    const graphName =
      params.graphType === "HAZARD" ? "hazard_extraction_graph" : "dispatch_planner_graph";

    await this.repos.agentRuns.create({
      id: runId,
      venueId: params.venueId,
      incidentId: params.incidentId,
      graphName,
      model: process.env.OPENROUTER_MODEL ?? "rule-assisted",
      promptVersion: PROMPT_VERSION,
      inputsJson: {
        graphType: params.graphType,
        targetType: params.targetType ?? null,
        targetId: params.targetId ?? null,
        responderTypes: params.responderTypes ?? null,
      },
      outputsJson: null,
      approvalOutcome: null,
      error: null,
      createdAt: new Date(),
      completedAt: null,
    });

    let createdProposal: Proposal | null = null;
    const graph = this.buildProposalWorkflow(params.actor, async () => {
      if (params.graphType === "HAZARD") {
        createdProposal = await this.toolkit.proposeHazard(params.actor, {
          venueId: params.venueId,
          incidentId: params.incidentId,
          agentRunId: runId,
          targetType: params.targetType ?? "NODE",
          targetId: params.targetId ?? "STAIR-A",
          hazardType: params.hazardType ?? "FIRE",
          description: "Agent-proposed hazard from distress signals",
        });
      } else {
        createdProposal = await this.toolkit.proposeDispatch(params.actor, {
          venueId: params.venueId,
          incidentId: params.incidentId,
          agentRunId: runId,
          responderTypes: params.responderTypes ?? ["fire", "medical"],
        });
      }
      return createdProposal;
    });

    const signals = await this.repos.signals.listByVenue(params.venueId);
    const summaries = signals
      .filter((s) => s.rawText)
      .map((s) => String(s.rawText).slice(0, 120));

    await graph.invoke(
      {
        venueId: params.venueId,
        incidentId: params.incidentId,
        agentRunId: runId,
        proposalType: params.graphType,
        rosterCount: 0,
        signalSummaries: summaries,
        proposalId: null,
        proposalStatus: null,
        decisionApproved: null,
      },
      { configurable: { thread_id: threadId } },
    );

    if (!createdProposal) {
      throw new Error("Proposal graph failed to create proposal");
    }

    const latestProposal =
      (await this.repos.proposals.findById(params.venueId, (createdProposal as Proposal).id)) ??
      createdProposal;

    return {
      threadId,
      runId,
      proposal: latestProposal,
      interrupted: latestProposal.status === "PENDING",
    };
  }

  async resumeProposalGraph(params: {
    threadId: string;
    runId: string;
    approved: boolean;
  }): Promise<{ approvalOutcome: string }> {
    const approvalOutcome = params.approved ? "APPROVED" : "REJECTED";
    await this.repos.agentRuns.complete({
      id: params.runId,
      outputsJson: { threadId: params.threadId, approved: params.approved },
      approvalOutcome,
      error: null,
      completedAt: new Date(),
    });
    return { approvalOutcome };
  }

  private buildProposalWorkflow(
    actor: Actor,
    createProposalFn: () => Promise<Proposal>,
  ) {
    return new StateGraph(ProposalState)
      .addNode("read_context", async (state) => {
        const roster = await this.toolkit.readRoster(actor, state.venueId);
        return { rosterCount: roster.length };
      })
      .addNode("create_proposal", async () => {
        const prop = await createProposalFn();
        return { proposalId: prop.id, proposalStatus: prop.status };
      })
      .addNode("await_approval", async (state) => {
        if (state.proposalStatus !== "PENDING") {
          return { decisionApproved: state.proposalStatus === "APPROVED" };
        }
        const decision = Command ? undefined : undefined;
        void decision;
        // LangGraph interrupt() pauses execution and checkpoints state in PostgreSQL/MemorySaver
        const resumed = interrupt({
          proposalId: state.proposalId,
          proposalType: state.proposalType,
        }) as { approved?: boolean } | undefined;
        return { decisionApproved: Boolean(resumed?.approved) };
      })
      .addEdge(START, "read_context")
      .addEdge("read_context", "create_proposal")
      .addEdge("create_proposal", "await_approval")
      .addEdge("await_approval", END)
      .compile({ checkpointer: this.checkpointer });
  }
}
