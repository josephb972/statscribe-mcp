# @statscribe/mcp

[![npm](https://img.shields.io/npm/v/@statscribe/mcp)](https://www.npmjs.com/package/@statscribe/mcp)
[![license](https://img.shields.io/npm/l/@statscribe/mcp)](./LICENSE)

**Your website's personal analyst, inside your AI coding tool.** StatScribe turns your Plausible or GA4 data into plain-English briefings with one clear action per day. This MCP server lets Claude Code, Claude Desktop and Cursor read that briefing, make the fix, and track what followed. StatScribe never collects visitor data itself; it only reads from your existing analytics.

Lets Claude Desktop, Claude Code, Cursor, or any MCP-compatible AI coding assistant pull your StatScribe analytics briefing directly into a coding session — no dashboard visit required.

Pro feature. Requires a StatScribe account with an active Pro subscription.

## 1. Get an API key

1. Open StatScribe → click your account menu → **Settings**.
2. Scroll to **Connect to AI Tools (MCP)** → click **Generate API Key**.
3. Copy the key shown (`sk_live_...`) — it is only shown once.

## 2. Add it to your AI tool

### Claude Desktop

Open your Claude Desktop config file:
- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

Add (or merge into) the `mcpServers` object:

```json
{
  "mcpServers": {
    "statscribe": {
      "command": "npx",
      "args": ["-y", "@statscribe/mcp"],
      "env": {
        "STATSCRIBE_API_KEY": "sk_live_your_key_here"
      }
    }
  }
}
```

Restart Claude Desktop. You should see "statscribe" listed under the tools (🔌) icon.

### Cursor

Open `~/.cursor/mcp.json` (or Cursor Settings → MCP) and add the same `mcpServers` block as above. Restart Cursor.

### Claude Code

```bash
claude mcp add statscribe -e STATSCRIBE_API_KEY=sk_live_your_key_here -- npx -y @statscribe/mcp
```

**Windows (PowerShell):** `claude` is a script there and mangles `--`, so run the command through `cmd` and set the key first:

```powershell
$env:STATSCRIBE_API_KEY = "sk_live_your_key_here"
cmd /c "claude mcp add statscribe -e STATSCRIBE_API_KEY=%STATSCRIBE_API_KEY% -- cmd /c npx -y @statscribe/mcp"
```

Without a `cmd /c` prefix on the server command, some Windows setups cannot start `npx`. Run `npx` from a normal folder, not from inside this package's own folder.

## 3. Try it

Ask your AI assistant something like:

> "What should I improve on my site right now?"

It should call `get_site_briefing` automatically and answer using your real analytics data.

### The full loop

1. `get_site_briefing` gives one clear action and an `action_id`.
2. `get_fix_brief` turns that action into a concrete implementation brief; the assistant makes the change.
3. Once it ships, `mark_action` (status `done`) captures today's baseline and starts a 7-day measurement.
4. A week later, `list_actions` shows what followed. Future briefings remember it too, so StatScribe doesn't suggest the same thing twice.

Site Reader findings work the same way: `get_site_audit` → fix → `mark_audit_fixed`.

## Tools exposed

| Tool | What it returns |
|---|---|
| `get_site_briefing` | Headline, summary, 3 insights, one recommended action (with `action_id`), alerts. Written in your chosen analyst voice and aware of what you already tried |
| `get_site_stats` | Raw numbers: visitors, bounce rate, top pages, sources, channels, timeseries |
| `get_site_alerts` | Just the active alerts, for a quick check |
| `get_fix_brief` | Expands a briefing's `action` into a concrete, paste-ready implementation brief |
| `get_site_audit` | Site Reader audit of the live site (`audit_id`): score, summary and up to 5 ranked findings, each with a `key`, `fixed_at` and a paste-ready `agent_brief`. Findings are hypotheses from reading the page, not visitor-session data. Reuses an audit from the last 7 days or runs a new one (3 per day) |
| `list_actions` | Tracked actions and their 7-day results (what followed, never claimed as the cause) |
| `mark_action` | Mark a briefing action `done` (starts measurement) or `skipped` |
| `mark_audit_fixed` | Mark a Site Reader finding fixed (by `audit_id` + finding `key`); tracked like an action |

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `STATSCRIBE_API_KEY` | Yes | Your API key from Settings → Connect to AI Tools |
| `STATSCRIBE_API_URL` | No | Override the StatScribe API base URL (defaults to `https://app.statscribe.app`) — useful for local development against `vercel dev` |

## Troubleshooting

- **"STATSCRIBE_API_KEY is not set"** — the env var isn't reaching the process. Double-check your MCP client config's `env` block.
- **"Pro plan required"** — MCP access requires an active Pro subscription.
- **"No analytics provider connected"** — connect Plausible or GA4 in the StatScribe dashboard first.
- **Tool calls time out** — briefings call Claude and can take a few seconds, especially with a live screenshot; this is expected on the first call for a site.

## About this repository

This is the public home of the `@statscribe/mcp` package. The server only forwards tool calls to the StatScribe API, so it contains no analytics logic. StatScribe itself is at https://statscribe.app.
