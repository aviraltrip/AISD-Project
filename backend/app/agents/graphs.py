from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any, TypedDict

from langchain_openai import ChatOpenAI
from pydantic import SecretStr
from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import Command, interrupt

from app.config import settings
from app.domain.triage_rules import (
    classify_by_rules,
    detect_language,
    validate_provider_triage_output,
)
from app.domain.types import (
    Actor,
    HazardTargetType,
    IncidentType,
    Proposal,
    ProposalStatus,
    SignalType,
)
from app.ports.providers import TriageProvider
from app.ports.repositories import Repositories

from .tools import AgentToolContext, AgentToolkit

PROMPT_VERSION = "v2.0.0-py"


class TriageState(TypedDict):
    text: str
    language: str
    category: str
    severity: int
    degraded: bool


class ProposalGraphState(TypedDict):
    venue_id: str
    incident_id: str
    agent_run_id: str
    roster_count: int
    signal_summaries: list[str]
    proposal_id: str | None
    proposal_status: str | None
    decision_approved: bool | None


class ResQRouteAgents:
    def __init__(
        self,
        repos: Repositories,
        toolkit: AgentToolkit,
        triage_provider: TriageProvider | None = None,
        checkpointer: BaseCheckpointSaver[Any] | None = None,
    ) -> None:
        self.repos = repos
        self.toolkit = toolkit
        self.triage_provider = triage_provider
        self.checkpointer: BaseCheckpointSaver[Any] = checkpointer or MemorySaver()
        self._proposal_graphs: dict[str, Any] = {}

    def _build_llm(self) -> ChatOpenAI | None:
        if not settings.openrouter_api_key:
            return None
        return ChatOpenAI(
            model=settings.openrouter_model,
            api_key=SecretStr(settings.openrouter_api_key),
            base_url="https://openrouter.ai/api/v1",
            temperature=0,
        )

    async def run_triage_graph(
        self,
        venue_id: str,
        text: str,
        incident_id: str | None = None,
    ) -> dict[str, Any]:
        run_id = f"run-{uuid.uuid4()}"
        await self.repos.agent_runs.create(
            run_id=run_id,
            venue_id=venue_id,
            incident_id=incident_id,
            graph_name="triage_graph",
            model=settings.openrouter_model,
            prompt_version=PROMPT_VERSION,
            inputs={"text": text},
        )

        async def detect_lang_node(state: TriageState) -> dict[str, Any]:
            return {"language": detect_language(state["text"])}

        async def classify_node(state: TriageState) -> dict[str, Any]:
            if self.triage_provider is None:
                fb = classify_by_rules(SignalType.TEXT, state["text"])
                return {
                    "category": fb.category.value,
                    "severity": fb.severity,
                    "degraded": True,
                }
            try:
                raw = await self.triage_provider.triage(
                    text=state["text"], language_hint=state["language"]
                )
                validated = validate_provider_triage_output(
                    {
                        "severity": raw.severity,
                        "category": raw.category.value,
                        "language": raw.language,
                    }
                )
                if validated is None:
                    fb = classify_by_rules(SignalType.TEXT, state["text"])
                    return {"category": fb.category.value, "severity": fb.severity, "degraded": True}
                return {
                    "category": validated.category.value,
                    "severity": validated.severity,
                    "language": validated.language,
                    "degraded": False,
                }
            except Exception:
                fb = classify_by_rules(SignalType.TEXT, state["text"])
                return {"category": fb.category.value, "severity": fb.severity, "degraded": True}

        builder = StateGraph(TriageState)
        builder.add_node("detect_language", detect_lang_node)
        builder.add_node("classify", classify_node)
        builder.add_edge(START, "detect_language")
        builder.add_edge("detect_language", "classify")
        builder.add_edge("classify", END)
        graph = builder.compile(checkpointer=self.checkpointer)

        final = await graph.ainvoke(
            {
                "text": text,
                "language": "EN",
                "category": "GENERAL",
                "severity": 2,
                "degraded": False,
            },
            config={"configurable": {"thread_id": run_id}},
        )

        await self.repos.agent_runs.complete(
            venue_id=venue_id,
            run_id=run_id,
            completed_at=datetime.now(timezone.utc),
            outputs={
                "severity": final["severity"],
                "category": final["category"],
                "language": final["language"],
                "degraded": final["degraded"],
            },
            approval_outcome="AUTO_TRIAGE",
        )
        return {
            "severity": final["severity"],
            "category": IncidentType(final["category"]),
            "language": final["language"],
            "degraded": final["degraded"],
            "agent_run_id": run_id,
        }

    async def run_hazard_extraction_graph(
        self,
        actor: Actor,
        venue_id: str,
        incident_id: str,
        target_type: HazardTargetType = HazardTargetType.NODE,
        target_id: str | None = None,
        hazard_type: IncidentType = IncidentType.FIRE,
        description: str | None = None,
    ) -> tuple[Proposal | None, str]:
        run_id = f"run-{uuid.uuid4()}"
        await self.repos.agent_runs.create(
            run_id=run_id,
            venue_id=venue_id,
            incident_id=incident_id,
            graph_name="hazard_extraction_graph",
            model=settings.openrouter_model,
            prompt_version=PROMPT_VERSION,
            inputs={
                "venue_id": venue_id,
                "incident_id": incident_id,
                "target_type": target_type.value,
                "target_id": target_id,
                "hazard_type": hazard_type.value,
            },
        )

        async def read_context_node(state: ProposalGraphState) -> dict[str, Any]:
            roster = await self.toolkit.invoke_tool(
                "read_roster",
                AgentToolContext(actor, venue_id, incident_id, run_id),
                {"venue_id": venue_id},
            )
            signals = await self.repos.signals.list_by_venue(venue_id, incident_id)
            return {
                "roster_count": len(roster),
                "signal_summaries": [s.raw_text or s.type.value for s in signals[:10]],
            }

        async def propose_hazard_node(state: ProposalGraphState) -> dict[str, Any]:
            resolved_target_id = target_id
            resolved_desc = description or "Extracted from active distress signals"

            if not resolved_target_id:
                llm = self._build_llm()
                nodes, _ = await self.repos.graph.get_venue_graph(venue_id)
                if llm is not None and state["signal_summaries"]:
                    node_list = [{"id": n.id, "code": n.code, "type": n.node_type.value} for n in nodes]
                    prompt = (
                        f"Signals: {state['signal_summaries']}. Nodes: {node_list}. "
                        'Return JSON {"target_id": string, "description": string}.'
                    )
                    resp = await llm.ainvoke(prompt)
                    parsed = json.loads(str(resp.content))
                    resolved_target_id = parsed.get("target_id")
                    resolved_desc = parsed.get("description", resolved_desc)
                elif nodes:
                    non_exit = next((n for n in nodes if not n.is_exit), nodes[0])
                    resolved_target_id = non_exit.id

            proposal: Proposal = await self.toolkit.invoke_tool(
                "propose_hazard",
                AgentToolContext(actor, venue_id, incident_id, run_id),
                {
                    "target_type": target_type.value,
                    "target_id": resolved_target_id or "",
                    "hazard_type": hazard_type.value,
                    "description": resolved_desc,
                },
            )
            return {
                "proposal_id": proposal.id,
                "proposal_status": proposal.status.value,
            }

        async def approval_gate_node(state: ProposalGraphState) -> dict[str, Any]:
            if state["proposal_status"] != ProposalStatus.PENDING.value:
                return {"decision_approved": state["proposal_status"] == ProposalStatus.APPROVED.value}
            decision = interrupt({"proposal_id": state["proposal_id"], "type": "HAZARD"})
            return {"decision_approved": bool(decision.get("approved", False))}

        builder = StateGraph(ProposalGraphState)
        builder.add_node("read_context", read_context_node)
        builder.add_node("propose_hazard", propose_hazard_node)
        builder.add_node("approval_gate", approval_gate_node)
        builder.add_edge(START, "read_context")
        builder.add_edge("read_context", "propose_hazard")
        builder.add_edge("propose_hazard", "approval_gate")
        builder.add_edge("approval_gate", END)
        graph = builder.compile(checkpointer=self.checkpointer)
        self._proposal_graphs[run_id] = graph

        try:
            result = await graph.ainvoke(
                {
                    "venue_id": venue_id,
                    "incident_id": incident_id,
                    "agent_run_id": run_id,
                    "roster_count": 0,
                    "signal_summaries": [],
                    "proposal_id": None,
                    "proposal_status": None,
                    "decision_approved": None,
                },
                config={"configurable": {"thread_id": run_id}},
            )
            prop = (
                await self.repos.proposals.find_by_id(venue_id, result["proposal_id"])
                if result.get("proposal_id")
                else None
            )
            await self.repos.agent_runs.complete(
                venue_id=venue_id,
                run_id=run_id,
                completed_at=datetime.now(timezone.utc),
                outputs={"proposalId": prop.id if prop else None},
                approval_outcome=prop.status.value if prop else "PENDING",
            )
            return prop, run_id
        except Exception as exc:
            await self.repos.agent_runs.complete(
                venue_id=venue_id,
                run_id=run_id,
                completed_at=datetime.now(timezone.utc),
                error=str(exc),
                approval_outcome="FAILED",
            )
            raise

    async def run_dispatch_planner_graph(
        self,
        actor: Actor,
        venue_id: str,
        incident_id: str,
        responder_types: list[str] | None = None,
        rationale: str | None = None,
    ) -> tuple[Proposal | None, str]:
        run_id = f"run-{uuid.uuid4()}"
        await self.repos.agent_runs.create(
            run_id=run_id,
            venue_id=venue_id,
            incident_id=incident_id,
            graph_name="dispatch_planner_graph",
            model=settings.openrouter_model,
            prompt_version=PROMPT_VERSION,
            inputs={
                "venue_id": venue_id,
                "incident_id": incident_id,
                "responder_types": responder_types,
            },
        )

        async def read_context_node(state: ProposalGraphState) -> dict[str, Any]:
            roster = await self.toolkit.invoke_tool(
                "read_roster",
                AgentToolContext(actor, venue_id, incident_id, run_id),
                {"venue_id": venue_id},
            )
            return {"roster_count": len(roster)}

        async def propose_dispatch_node(state: ProposalGraphState) -> dict[str, Any]:
            resolved_types = responder_types
            resolved_rationale = rationale or "Planned from active incident severity"
            if not resolved_types:
                incident = await self.repos.incidents.find_by_id(venue_id, incident_id)
                if incident is not None:
                    policy = await self.repos.venues.get_policy(venue_id, incident.type)
                    resolved_types = policy.responder_types if policy else ["fire"]
                else:
                    resolved_types = ["fire"]

            proposal: Proposal = await self.toolkit.invoke_tool(
                "propose_dispatch",
                AgentToolContext(actor, venue_id, incident_id, run_id),
                {"responder_types": resolved_types, "rationale": resolved_rationale},
            )
            return {
                "proposal_id": proposal.id,
                "proposal_status": proposal.status.value,
            }

        async def approval_gate_node(state: ProposalGraphState) -> dict[str, Any]:
            if state["proposal_status"] != ProposalStatus.PENDING.value:
                return {"decision_approved": state["proposal_status"] == ProposalStatus.APPROVED.value}
            decision = interrupt({"proposal_id": state["proposal_id"], "type": "DISPATCH"})
            return {"decision_approved": bool(decision.get("approved", False))}

        builder = StateGraph(ProposalGraphState)
        builder.add_node("read_context", read_context_node)
        builder.add_node("propose_dispatch", propose_dispatch_node)
        builder.add_node("approval_gate", approval_gate_node)
        builder.add_edge(START, "read_context")
        builder.add_edge("read_context", "propose_dispatch")
        builder.add_edge("propose_dispatch", "approval_gate")
        builder.add_edge("approval_gate", END)
        graph = builder.compile(checkpointer=self.checkpointer)
        self._proposal_graphs[run_id] = graph

        try:
            result = await graph.ainvoke(
                {
                    "venue_id": venue_id,
                    "incident_id": incident_id,
                    "agent_run_id": run_id,
                    "roster_count": 0,
                    "signal_summaries": [],
                    "proposal_id": None,
                    "proposal_status": None,
                    "decision_approved": None,
                },
                config={"configurable": {"thread_id": run_id}},
            )
            prop = (
                await self.repos.proposals.find_by_id(venue_id, result["proposal_id"])
                if result.get("proposal_id")
                else None
            )
            await self.repos.agent_runs.complete(
                venue_id=venue_id,
                run_id=run_id,
                completed_at=datetime.now(timezone.utc),
                outputs={"proposalId": prop.id if prop else None},
                approval_outcome=prop.status.value if prop else "PENDING",
            )
            return prop, run_id
        except Exception as exc:
            await self.repos.agent_runs.complete(
                venue_id=venue_id,
                run_id=run_id,
                completed_at=datetime.now(timezone.utc),
                error=str(exc),
                approval_outcome="FAILED",
            )
            raise

    async def resume_proposal_thread(self, thread_id: str, approved: bool) -> dict[str, Any]:
        graph = self._proposal_graphs.pop(thread_id, None)
        if graph is None:
            return {"decision_approved": approved}
        return await graph.ainvoke(
            Command(resume={"approved": approved}),
            config={"configurable": {"thread_id": thread_id}},
        )
