# HydraDB Grok Build Plugin

Automatic long-term memory for [Grok Build](https://docs.x.ai/build/overview)
(xAI's coding agent), powered by [HydraDB](https://hydradb.com).

Grok Build's plugin system is Claude-Code-compatible (`.grok-plugin/plugin.json`
+ `hooks/hooks.json` with `${CLAUDE_PLUGIN_ROOT}` and `additionalContext`
injection), so this is a full plugin on the same shared engine
(`scripts/plugin.mjs`) as the Claude Code / Codex plugins - with real per-prompt
auto-recall, not just MCP tools.

## What it does

| Grok Build hook | Engine action |
|---|---|
| `SessionStart` | print status + async workspace sync |
| `UserPromptSubmit` | recall relevant memory/knowledge, inject as `additionalContext` |
| `PostToolUse` (file writes) | incremental workspace sync |
| `Stop` | capture the completed turn |

## Prerequisites

- Node.js >= 18
- A HydraDB account: API key + tenant ID ([hydradb.com](https://hydradb.com))
- Grok Build installed

## Install

```bash
export HYDRADB_API_KEY="your-api-key"
export HYDRADB_DATABASE="your-tenant-id"
```

Install the plugin in Grok Build (from a local checkout, or once listed, via the
marketplace):

```
/marketplace        # browse and install
```

To publish to the official catalog, submit a PR adding this repo to
[`xai-org/plugin-marketplace`](https://github.com/xai-org/plugin-marketplace).

## Configuration

Config keys, environment overrides, and capture/search/ingest modes are identical
to the other HydraDB plugins - see `config.example.json`.

## MCP alternative

If you only want pull-style recall (agent-invoked tools), skip the plugin and add
the MCP server instead:

```bash
grok mcp add --transport http hydradb https://mcp.hydradb.com/mcp \
  --header 'Authorization: Bearer ${HYDRADB_API_KEY}' \
  --header 'X-HydraDB-Database: ${HYDRADB_DATABASE}'
```

Keep the single quotes. Then Grok stores `${HYDRADB_API_KEY}` and `${HYDRADB_DATABASE}`
as written, and replaces them with the environment values when it loads the config. Your
key does not go into `~/.grok/config.toml`.

You can also put `grok-mcp.snippet.json` in a project `.mcp.json` file, which Grok Build
also reads. Grok Build starts a project `.mcp.json` server only after you trust the
folder (accept the trust prompt, or run `grok --trust` in the folder once). For a custom connector at `grok.com/connectors`, use the same URL and
headers. The MCP server needs the `/mcp` path and the `X-HydraDB-Database` header.
Without the header, it rejects every request with `400 Missing Hydra DB database`.

Grok Build does not add prompt-hook context to the model context, so the plugin
cannot recall on its own in Grok Build. Use MCP (or the `/query` skill) for recall.

## HydraDB API

The plugin calls the HydraDB v2 API. For the API reference, see
[docs.hydradb.com/api-reference/v2](https://docs.hydradb.com/api-reference/v2).

## License

Apache-2.0 - Copyright (c) 2026 HydraDB

## Offline behavioral tests

Run the query and metadata regression tests with Node.js:

```bash
node --test tests/openapi-query.test.mjs
```
