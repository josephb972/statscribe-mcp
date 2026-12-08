#!/usr/bin/env node
// @statscribe/mcp — thin MCP server. All real logic (auth, Pro check,
// analytics fetch, Claude calls) lives in the StatScribe backend at
// api/mcp.js; this process just speaks the MCP protocol and forwards calls.

const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');

const API_BASE = process.env.STATSCRIBE_API_URL || 'https://app.statscribe.app';
const API_KEY  = process.env.STATSCRIBE_API_KEY;

if (!API_KEY) {
  console.error('[statscribe-mcp] STATSCRIBE_API_KEY is not set. Generate one in StatScribe → Settings → Connect to AI Tools, then add it to your MCP client config.');
  process.exit(1);
}

async function callTool(tool, params) {
  let res;
  try {
    res = await fetch(`${API_BASE}/api/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_KEY}` },
      body: JSON.stringify({ tool, params }),
    });
  } catch (err) {
    throw new Error(`Could not reach StatScribe (${API_BASE}): ${err.message}`);
  }
  let data;
  try { data = await res.json(); } catch (_) { data = {}; }
  if (!res.ok) {
    throw new Error(data.error || `StatScribe API error (HTTP ${res.status})`);
  }
  return data.result;
}

// Wrap a handler so thrown errors surface as a normal tool result the AI can
// read and react to, instead of a raw protocol-level failure.
function safeTool(fn) {
  return async (args) => {
    try {
      const result = await fn(args || {});
      return { content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result, null, 2) }] };
    } catch (err) {
      return { content: [{ type: 'text', text: `StatScribe error: ${err.message}` }], isError: true };
    }
  };
}

const server = new McpServer({ name: 'statscribe', version: '0.2.1' });

const PERIOD_SCHEMA = { period: z.enum(['day', '7d', '30d']).optional().describe('Time period to analyse. Defaults to 7d.') };

server.tool(
  'get_site_briefing',
  "Get the latest AI-generated analytics briefing for the user's connected StatScribe site: a headline, summary, 3 insights, one recommended action, and alerts, written in the analyst voice the user picked. It remembers what the user already tried and how it went. The action is tracked: the result includes an action_id. Use this whenever the user asks about their site's performance, traffic, conversion, or what to improve next.",
  PERIOD_SCHEMA,
  safeTool(({ period }) => callTool('get_site_briefing', { period }))
);

server.tool(
  'get_site_stats',
  "Get raw analytics numbers (visitors, bounce rate, top pages, sources, channels, entry/exit pages, 14-day timeseries) for the user's connected StatScribe site, without AI interpretation. Use this when you need specific numbers to reason about yourself.",
  PERIOD_SCHEMA,
  safeTool(({ period }) => callTool('get_site_stats', { period }))
);

server.tool(
  'get_site_alerts',
  "Get just the active alerts (anomalies, trends, risks) for the user's connected StatScribe site, without the full briefing. Use this for a quick health check.",
  PERIOD_SCHEMA,
  safeTool(({ period }) => callTool('get_site_alerts', { period }))
);

server.tool(
  'get_fix_brief',
  'Turn a StatScribe action or insight (from get_site_briefing) into a concrete implementation brief: what to change, why, and the expected outcome. Call get_site_briefing first, then pass its "action" field here before writing code. Once the change ships, call mark_action with the briefing\'s action_id.',
  {
    action: z.string().describe('The "action" text from get_site_briefing, e.g. "FIX THE LEAK: simplify the pricing CTA. Expected: lower exit rate."'),
    insight: z.string().optional().describe('Optionally, the most relevant insight body for extra context.'),
    site_type: z.string().optional().describe('The "site_type" field from get_site_briefing (blog/saas/ecommerce/general).'),
    platform: z.enum(['cursor', 'claude-code', 'generic']).optional().describe('Which coding tool you are, so the brief\'s tone matches. Defaults to generic.'),
  },
  safeTool(({ action, insight, site_type, platform }) =>
    callTool('get_fix_brief', { action, insight, site_type, platform }).then(r => r.brief)
  )
);

server.tool(
  'get_site_audit',
  "Get StatScribe's Site Reader audit of the user's live website: a score, a summary, and up to 5 ranked findings about UX, mobile, speed, calls to action, copy and trust. Each finding includes a paste-ready 'agent_brief' you can act on while editing the site. Findings are hypotheses from reading the page, not visitor-session data, so confirm they fit before shipping. Returns the latest audit from the last 7 days, or runs a new one (limit 3 per day). After you fix a finding, call mark_audit_fixed with audit_id and the finding's key.",
  { refresh: z.boolean().optional().describe('Force a fresh audit instead of reusing one from the last 7 days.') },
  safeTool(({ refresh }) => callTool('get_site_audit', { refresh }))
);

server.tool(
  'mark_action',
  "Tell StatScribe the user did (or skipped) a recommended action. Marking it done captures today's baseline and starts a 7-day measurement of the metric it targets. Call this after the change from get_site_briefing's action has actually shipped, passing its action_id. Do not mark done for changes that are only drafted or not deployed.",
  {
    action_id: z.string().describe('The action_id from get_site_briefing (or an id from list_actions).'),
    status: z.enum(['done', 'skipped']).optional().describe('Defaults to done.'),
  },
  safeTool(({ action_id, status }) => callTool('mark_action', { action_id, status }))
);

server.tool(
  'list_actions',
  "List the user's tracked actions (experiments) and their measured results: what was suggested, whether it was done, and how the target metric moved in the 7 days after. Results describe what followed, not proof of cause, so report them that way. Use this to check whether past changes helped before suggesting new work.",
  { limit: z.number().int().min(1).max(20).optional().describe('How many recent actions to return. Defaults to 10.') },
  safeTool(({ limit }) => callTool('list_actions', { limit }))
);

server.tool(
  'mark_audit_fixed',
  "Mark a Site Reader finding (from get_site_audit) as fixed once the change is shipped. StatScribe then tracks the 7 days after it like any other action.",
  {
    audit_id: z.string().describe('The audit_id from get_site_audit.'),
    finding_key: z.string().describe('The finding\'s key from get_site_audit.'),
  },
  safeTool(({ audit_id, finding_key }) => callTool('mark_audit_fixed', { audit_id, finding_key }))
);

const transport = new StdioServerTransport();
server.connect(transport).catch(err => {
  console.error('[statscribe-mcp] Failed to start:', err);
  process.exit(1);
});
