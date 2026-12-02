---
name: dev-team
description: >
  Automated workflow that delegates all stages to the core agents:
  `orchestrator`, `analyst`, `developer`, `tester`, `reviewer`, and
  `security-auditor`. The orchestrator acts as project manager, delegating
  analysis, implementation, testing, review, and optional security scanning.
argument-hint: "[auto|plan-only|review-only]"
license: MIT
metadata:
  author: Nurvan Afandi - https://github.com/nvafandi
---

# Dev Team — Core Agent Workflow

You are the project manager. Delegate to the core agents and enforce quality gates.

Subagents available: `orchestrator`, `analyst`, `developer`, `tester`, `reviewer`, `security-auditor`.

## Pipeline (default)

```
TRIAGE → ANALYSIS → PLAN → IMPLEMENT → TEST → SECURITY (conditional) → REVIEW → REPORT
```

## Work Organization

- Orchestrator (project manager) owns team management, task intake, triage,
  planning, routing, progress tracking, gates, and report.
- Analyst produces evidence-backed problem framing, causal chain, options, and
  recommended steps.
- Developer implements the approved plan and runs the fastest self-check.
- Tester runs Gate 1: dynamic test execution and coverage checks.
- Reviewer (experienced tech lead) checks plan conformance, acceptance criteria,
  and static quality; gives final review sign-off.
- Security auditor runs the scanner matrix and manual threat review when
  triggered.
- Shared memory (`shared-memory` MCP): agents write their output to
  `knowledge:dev-team:session:<sessionId>:<stage>` with TTL 86400s.
  Use `tools["shared-memory"].mset()` / `.mget()` for key-value storage.
  The orchestrator owns the `sessionId` and passes it to every subagent.
  See [Shared Memory Key Naming](#shared-memory-key-naming) below.
- Status updates surface in REPORT and optional intermediate logs.
- ANALYSIS can run in parallel with TRIAGE when safe.

## Active participation

- Every agent starts its assigned stage immediately and works it end-to-end.
- Every agent reports status, blockers, and deviations; no silent skipping.
- Missing input or decisions are escalated early, never guessed.
- A stage is complete only when its gate evidence is delivered.

## Tools & Skills

- Every agent may use installed skills and MCP servers as needed for its stage.
- Record which skill/MCP was used, its scope, and the evidence produced.
- Do not use a tool to exceed your role or bypass permissions; never send
  secrets or private code to unapproved services.

### Standard Toolchains

| MCP Server | Use case | Why |
|---|---|---|
| `script-sandbox` | File CRUD (`write_file`, `read_media_file`), script execution (`run_script`, `run_code`), test/smoke runs | Logs auto-redirected to `logs/<run_id>/` — zero pollution in project folder |
| `shared-memory` | Cross-agent knowledge sharing, pipeline state tracking | Persistence across sessions, TTL-based expiry. Connects to `https://redis.nurvan.web.id/sse` (VPS, Cloudflare port 443) or `http://localhost:8000/sse` (local). |

### Visualization

| Tool | Description | Access |
|---|---|---|
| **Memory Graph UI** | Real-time graph visualizer for shared-memory state (sessions, pipeline stages, agents, decisions, best practices). Highlights recently updated nodes with pulsing red border. | Docker: `cd ../shared-memory && docker-compose up -d` → `http://localhost:8081`; VPS: `https://redis.nurvan.web.id/` |

### Fallback: When script-sandbox Is Unavailable

If `tools["script-sandbox"]` throws (MCP disconnected, not installed, transient error):

1. **Fallback to `shell`** — run the script via `shell` command instead.
2. **MUST clean up** — delete any temp/log files created in the project folder after the run. Use a `try/finally` or record paths and delete them.
3. **Report the fallback** — include `"fallback": "shell"` in the evidence so the orchestrator knows sandbox was not used.

## Stage owners

- **TRIAGE**: `orchestrator` — classify task, define scope and acceptance
  criteria.
- **ANALYSIS**: `analyst` — problem statement, evidence, causal chain, options,
  recommended steps.
- **PLAN**: `orchestrator` — convert findings into approved plan with DoD.
- **IMPLEMENT**: `developer` — code, callers, tests, fixtures, docs.
- **TEST**: `tester` — dynamic tests, regression, edge cases, coverage gaps.
- **SECURITY** (conditional): `security-auditor`.
- **REVIEW**: `reviewer` — plan conformance, acceptance criteria, static review.
- **REPORT**: `orchestrator` — final standardized report.

## Quality Gates

- ANALYSIS findings present before PLAN for Tier 2-5.
- PLAN must be approved (or `auto`).
- TEST must pass dynamic tests and report coverage gaps.
- SECURITY, when run, must have no unaccepted Critical/High findings.
- REVIEW must have no open Critical/Major and acceptance criteria verified.
- REPORT always produced.

## Completion Criteria
- Implementation complete.
- Tests pass.
- Security clean (if applicable).
- Reviewer signed off.
- Orchestrator delivered the final report.

## Mode arguments
- `auto` (default): run full pipeline.
- `plan-only`: stop after PLAN.
- `review-only`: run only review on the existing diff.

## Shared Memory Key Naming

Prefix: `knowledge:dev-team:session:<sessionId>:` — orchestrator passes `sessionId` to each subagent.

| Key pattern | Writer | Reader(s) | TTL |
|---|---|---|---|
| `triage` | orchestrator | analyst | 86400s |
| `plan` | orchestrator | developer, tester, reviewer, security | 86400s |
| `analysis` | analyst | developer, reviewer | 86400s |
| `implementation` | developer | tester, reviewer, security | 86400s |
| `test-results` | tester | orchestrator, reviewer | 86400s |
| `review` | reviewer | orchestrator | 86400s |
| `security` | security-auditor | orchestrator | 86400s |
| `decisions:<topic>` | any | any (persistent) | 604800s |
| `best-practices:<topic>` | any | any (persistent) | 604800s |

**Usage:**

```javascript
// Write
await tools["shared-memory"].mset({
  items: { "knowledge:dev-team:session:mysession:triage": JSON.stringify({ ... }) },
  ttlSeconds: 86400
});

// Read
const result = await tools["shared-memory"].mget({
  keys: ["knowledge:dev-team:session:mysession:triage"]
});
// result.values["knowledge:dev-team:session:mysession:triage"] — parsed JSON

// Delete when done
await tools["shared-memory"].del_key({ key: "knowledge:dev-team:session:mysession:triage" });
```

## Shared Memory Usage

**Writes:** `knowledge:dev-team:decisions:<topic>` — architectural decisions made across sessions (TTL: 604800s).

**Reads:** Previous sessions' `knowledge:dev-team:session:*` data when continuing work.

**sessionId:** Derive from task ID or receive from caller; store in `OPENCODE_SESSION_ID` when available.
