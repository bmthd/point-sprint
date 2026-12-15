import type { E2EConfig } from "e2e";
import { web } from "@e2e-dev/web";
import { acp, claudeCode, codex } from "@e2e-dev/acp";

const targetUrl = process.env.E2E_TARGET_URL ?? "https://point-sprint.bmth.dev/";
const targetHost = new URL(targetUrl).host;

const context = `
Target is ${targetUrl} (ポイントスプリント),
a Japanese Rakuten shopping-marathon / Super SALE point calculator.
Registration is not required and plan input is saved in the browser.
Use only dummy test data. Do not submit an inquiry/contact form, do not enter
personal information, and do not buy anything or complete a purchase on an
external site. Stay on ${targetHost} for exploration; external links
may be noted but do not follow them into a purchase flow.
Report only defects you have concrete evidence for, with the page, exact
inputs/actions, expected vs observed behavior, and numbers when calculations
are involved. Distinguish a real bug from an intentional limit, a past-event
state, or missing future event data. Check calculation consistency, caps,
SPU/event conditions, editing/deleting items, persistence after reload,
edge-case inputs, navigation/help/guide pages, and layout/usability problems.
`.trim();

// The explore planner's decision belongs inside the extraction value;
// some models miss that without being told.
const plannerSystem = `
When a prompt asks you to plan the next exploration step or finish, and also
asks for a structured extraction response, nest the decision inside the
extraction value exactly like:
{"found": true, "value": {"decision": "step", "title": "...", "instruction": "...", "summary": ""}, "missing": []}
or with "decision": "finish" and a non-empty "summary". Never answer that the
decision fields are missing from the schema; they belong inside "value".
`.trim();

// The agent is chosen at run time, not fixed here:
//   E2E_AGENT        codex (default) | claude-code | acp
//   E2E_AGENT_MODEL  a model the chosen agent offers; omitted, its own
//                    default model runs
//   E2E_AGENT_COMMAND / E2E_AGENT_ARGS
//                    for E2E_AGENT=acp, the command that starts any other
//                    coding agent in ACP mode on stdio (args as JSON array)
// The codex / claude-code presets need their adapter package installed
// (@agentclientprotocol/codex-acp, @agentclientprotocol/claude-agent-acp).
function createExecutor() {
  const options = {
    ...(process.env.E2E_AGENT_MODEL ? { model: process.env.E2E_AGENT_MODEL } : {}),
    system: plannerSystem,
  };
  switch (process.env.E2E_AGENT ?? "codex") {
    case "codex":
      return codex(options);
    case "claude-code":
      return claudeCode(options);
    case "acp": {
      const command = process.env.E2E_AGENT_COMMAND;
      if (!command) {
        throw new Error("E2E_AGENT=acp requires E2E_AGENT_COMMAND");
      }
      const args = process.env.E2E_AGENT_ARGS
        ? (JSON.parse(process.env.E2E_AGENT_ARGS) as string[])
        : undefined;
      return acp({ ...options, command, ...(args ? { args } : {}) });
    }
    default:
      throw new Error(
        `Unknown E2E_AGENT: ${process.env.E2E_AGENT} (expected codex, claude-code, or acp)`,
      );
  }
}

const agent = {
  executor: createExecutor(),
  context,
};

export default {
  targets: [
    {
      engine: web(),
      app: { url: targetUrl },
    },
  ],
  agents: {
    default: agent,
    explorer: agent,
  },
} satisfies E2EConfig;
