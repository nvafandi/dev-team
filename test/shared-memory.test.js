#!/usr/bin/env node
// Integration test: shared-memory knowledge flow between dev-team agents
// Run: node test/shared-memory.test.js
// Requires: shared-memory MCP server connected

const sessionId = "ses_test_" + Date.now();

async function test(name, fn) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
  } catch (e) {
    console.log(`  FAIL  ${name}: ${e.message}`);
    process.exitCode = 1;
  }
}

async function main() {
  console.log(`Dev-Team Shared Memory Integration Test\nSession: ${sessionId}\n`);

  // Helper to access tools via MCP (works when run inside OpenCode)
  // When run standalone, this serves as documentation — run inside OpenCode.
  const tools = globalThis.tools || {};

  // 1. Orchestrator writes triage + plan
  await test("orchestrator writes triage", async () => {
    const r = await tools["shared-memory"].mset({
      items: {
        [`knowledge:dev-team:session:${sessionId}:triage`]: JSON.stringify({
          tier: "Tier 3", scope: ["file1.js"], acceptanceCriteria: ["tests pass"]
        })
      },
      ttlSeconds: 3600
    });
    if (!r.ok) throw new Error("mset failed: " + JSON.stringify(r));
  });

  await test("orchestrator writes plan", async () => {
    const r = await tools["shared-memory"].mset({
      items: {
        [`knowledge:dev-team:session:${sessionId}:plan`]: JSON.stringify({
          steps: ["implement feature"], filesToTouch: ["file1.js"], definitionOfDone: ["tests pass"]
        })
      },
      ttlSeconds: 3600
    });
    if (!r.ok) throw new Error("mset failed");
  });

  // 2. Analyst reads triage, writes analysis
  await test("analyst reads triage", async () => {
    const r = await tools["shared-memory"].mget({
      keys: [`knowledge:dev-team:session:${sessionId}:triage`]
    });
    const val = r.values?.[`knowledge:dev-team:session:${sessionId}:triage`];
    if (!val || val.tier !== "Tier 3") throw new Error("Expected Tier 3, got " + JSON.stringify(val));
  });

  await test("analyst writes analysis", async () => {
    const r = await tools["shared-memory"].mset({
      items: {
        [`knowledge:dev-team:session:${sessionId}:analysis`]: JSON.stringify({
          problem: "test problem", causalChain: ["cause A"], recommendation: "fix B"
        })
      },
      ttlSeconds: 3600
    });
    if (!r.ok) throw new Error("mset failed");
  });

  // 3. Developer reads plan + analysis, writes implementation + decisions
  await test("developer reads plan and analysis", async () => {
    const r = await tools["shared-memory"].mget({
      keys: [
        `knowledge:dev-team:session:${sessionId}:plan`,
        `knowledge:dev-team:session:${sessionId}:analysis`
      ]
    });
    const plan = r.values?.[`knowledge:dev-team:session:${sessionId}:plan`];
    const analysis = r.values?.[`knowledge:dev-team:session:${sessionId}:analysis`];
    if (!plan || !analysis) throw new Error("Missing plan or analysis");
  });

  await test("developer writes implementation + decisions", async () => {
    const r1 = await tools["shared-memory"].mset({
      items: {
        [`knowledge:dev-team:session:${sessionId}:implementation`]: JSON.stringify({
          filesChanged: ["file1.js"], selfCheck: { status: "PASS" }
        })
      },
      ttlSeconds: 3600
    });
    const r2 = await tools["shared-memory"].mset({
      items: {
        [`knowledge:dev-team:decisions:test-pattern`]: JSON.stringify({
          decision: "use mset", rationale: "batch writes"
        })
      },
      ttlSeconds: 3600
    });
    if (!r1.ok || !r2.ok) throw new Error("mset failed");
  });

  // 4. Tester reads implementation + plan, writes test-results
  await test("tester reads implementation and plan", async () => {
    const r = await tools["shared-memory"].mget({
      keys: [
        `knowledge:dev-team:session:${sessionId}:implementation`,
        `knowledge:dev-team:session:${sessionId}:plan`
      ]
    });
    if (!r.values?.[`knowledge:dev-team:session:${sessionId}:implementation`]) throw new Error("Missing implementation");
  });

  await test("tester writes test-results", async () => {
    const r = await tools["shared-memory"].mset({
      items: {
        [`knowledge:dev-team:session:${sessionId}:test-results`]: JSON.stringify({
          verdict: "PASS", commands: [{ command: "npm test", status: "PASSED" }]
        })
      },
      ttlSeconds: 3600
    });
    if (!r.ok) throw new Error("mset failed");
  });

  // 5. Reviewer reads all, writes review
  await test("reviewer reads all upstream outputs", async () => {
    const r = await tools["shared-memory"].mget({
      keys: [
        `knowledge:dev-team:session:${sessionId}:plan`,
        `knowledge:dev-team:session:${sessionId}:analysis`,
        `knowledge:dev-team:session:${sessionId}:implementation`,
        `knowledge:dev-team:session:${sessionId}:test-results`
      ]
    });
    const missing = ["plan", "analysis", "implementation", "test-results"].filter(
      k => !r.values?.[`knowledge:dev-team:session:${sessionId}:${k}`]
    );
    if (missing.length) throw new Error("Missing keys: " + missing.join(", "));
  });

  await test("reviewer writes review verdict", async () => {
    const r = await tools["shared-memory"].mset({
      items: {
        [`knowledge:dev-team:session:${sessionId}:review`]: JSON.stringify({
          findings: [], gateVerdict: "PASS"
        })
      },
      ttlSeconds: 3600
    });
    if (!r.ok) throw new Error("mset failed");
  });

  // 6. Verify full pipeline: orchestrator reads all agent statuses
  await test("orchestrator verifies complete pipeline", async () => {
    const r = await tools["shared-memory"].mget({
      keys: [
        `knowledge:dev-team:session:${sessionId}:triage`,
        `knowledge:dev-team:session:${sessionId}:plan`,
        `knowledge:dev-team:session:${sessionId}:analysis`,
        `knowledge:dev-team:session:${sessionId}:implementation`,
        `knowledge:dev-team:session:${sessionId}:test-results`,
        `knowledge:dev-team:session:${sessionId}:review`
      ]
    });
    const vals = r.values;
    const expectedKeys = [
      `knowledge:dev-team:session:${sessionId}:triage`,
      `knowledge:dev-team:session:${sessionId}:plan`,
      `knowledge:dev-team:session:${sessionId}:analysis`,
      `knowledge:dev-team:session:${sessionId}:implementation`,
      `knowledge:dev-team:session:${sessionId}:test-results`,
      `knowledge:dev-team:session:${sessionId}:review`
    ];
    const missing = expectedKeys.filter(k => !vals?.[k]);
    // decisions may or may not be there — not part of pipeline
    if (missing.length) throw new Error("Pipeline incomplete, missing: " + missing.join(", "));
  });

  // 7. Batch read benchmark
  await test("batch mset/mget performance (5 keys)", async () => {
    const batch = {};
    for (let i = 0; i < 5; i++) {
      batch[`test:bench:${i}`] = JSON.stringify({ idx: i, data: "x".repeat(100) });
    }
    const start = Date.now();
    const w = await tools["shared-memory"].mset({ items: batch, ttlSeconds: 60 });
    const r = await tools["shared-memory"].mget({ keys: Object.keys(batch) });
    const elapsed = Date.now() - start;
    if (!w.ok) throw new Error("mset failed");
    if (Object.keys(r.values).length !== 5) throw new Error("Expected 5 keys back");
    console.log(`    (${elapsed}ms for 5 writes + 5 reads)`);
  });

  // Cleanup test keys
  await test("cleanup test keys", async () => {
    for (const key of [
      ...["triage", "plan", "analysis", "implementation", "test-results", "review"].map(
        k => `knowledge:dev-team:session:${sessionId}:${k}`
      ),
      "knowledge:dev-team:decisions:test-pattern",
      ...["0", "1", "2", "3", "4"].map(i => `test:bench:${i}`)
    ]) {
      try { await tools["shared-memory"].del_key({ key }); } catch { /* skip if no perm */ }
    }
  });

  const exitCode = process.exitCode || 0;
  console.log(`\n${exitCode === 0 ? "ALL TESTS PASSED" : "SOME TESTS FAILED"} (exit code ${exitCode})`);
  process.exit(exitCode);
}

main().catch(e => { console.error("FATAL:", e); process.exit(1); });