# HydraDB Grok Build Plugin

Long-term memory for [Grok Build](https://docs.x.ai/build/overview)
(xAI's coding agent), powered by [HydraDB](https://hydradb.com).

Grok Build loads Claude Code style plugins (`.grok-plugin/plugin.json` and
`hooks/hooks.json` with `${CLAUDE_PLUGIN_ROOT}`). This plugin uses the same shared
engine (`scripts/plugin.mjs`) as the Claude Code and Codex plugins.

## What it does

Tested with Grok Build 1.0.98:

| Grok Build hook | Engine action | Works in Grok Build |
|---|---|---|
| `SessionStart` | print status + workspace sync | Sync: yes. Grok does not show the status text. |
| `UserPromptSubmit` | recall memory/knowledge, return it as `additionalContext` | No. Grok discards this output. |
| `PostToolUse` (file writes) | incremental workspace sync | Yes |
| `Stop` | capture the completed turn | Yes |

Grok Build does not add the `additionalContext` of a `UserPromptSubmit` hook to the
model context. The
[Grok Build hooks guide](https://github.com/xai-org/grok-build/blob/2bdd1d6a6369de0e8c68132ea4539e9abd9e14a8/crates/codegen/xai-grok-pager/docs/user-guide/10-hooks.md#userpromptsubmit-decision-control)
says: "stdout of an allowing hook is discarded (no `additionalContext`)". Thus recall
is not automatic in Grok Build. To get recall:

- Type `/query <your question>` in Grok Build. The plugin queries HydraDB and the
  agent uses the results.
- Or add the HydraDB MCP server (see [MCP alternative](#mcp-alternative)). Then the
  agent can call `hydradb_query` when it needs context.

The recall hook still queries HydraDB on each prompt (about 2 seconds), and Grok
discards the result. To skip it, set `HYDRADB_AUTO_RECALL=false`. `/query` still works.

The query and auto-recall skills use the plain query output, which wraps HydraDB's
server-rendered recall in `<hydradb-context>` after redaction. When it exceeds Grok's
default 20,000-byte Bash output budget, the plugin shows complete ranked results
that fit and points to a private text file with the full safe block. The agent can
open that file with Read, subject to Grok's usual Bash and Read permissions.
If Read cannot return an oversized single line, run
`node /path/to/plugin/scripts/plugin.mjs recall-page /path/to/recall-file.txt 0`
from the same workspace and follow the reported byte offsets. This command only
reads private recall files and returns at most 7,000 UTF-8 bytes per call.
These files are cleaned up on subsequent overflows
after seven days. For scripts, `query --json` keeps the structured fields and
includes the unbounded safe block in `additionalContext` when there is context.

Grok Build also ignores the `async` field of a hook, so the workspace sync hooks run
until they finish (time limit 120 seconds).

## Prerequisites

- Node.js >= 18
- A HydraDB account: API key + database ([hydradb.com](https://hydradb.com))
- Grok Build installed

## Install

```bash
export HYDRADB_API_KEY="your-api-key"
export HYDRADB_DATABASE="your-database"
```

Set these variables in the shell where you start `grok`. The plugin hooks read them.

Install the plugin from GitHub with the Grok Build CLI. To install Grok Build, see
[Installing the released binary](https://github.com/xai-org/grok-build#installing-the-released-binary).

```bash
grok plugin install hydra-db/hydradb-grok-plugin --trust
```

`--trust` lets the plugin hooks and skills run. Without it, Grok shows a warning and
does not install the plugin. Grok copies the plugin to `~/.grok/installed-plugins/`
and adds `hydradb` to `[plugins] enabled` in `~/.grok/config.toml`. Start a new
`grok` session to load the plugin. To see the plugin, run `grok plugin list`.

Other install sources:

- One fixed commit: `grok plugin install hydra-db/hydradb-grok-plugin@<commit-sha> --trust`.
  Grok checks that it got this commit, and `grok plugin update` does not change it.
- A local checkout: `grok plugin install /path/to/hydradb-grok-plugin --trust`.

To update, run `grok plugin update hydradb`. To remove, run
`grok plugin uninstall hydradb`. For more commands, see the
[Grok Build plugins guide](https://github.com/xai-org/grok-build/blob/2bdd1d6a6369de0e8c68132ea4539e9abd9e14a8/crates/codegen/xai-grok-pager/docs/user-guide/09-plugins.md).

The plugin is not in the official xAI marketplace yet, so `/marketplace` does not
show it. Use the commands above.

## Configuration

See `config.example.json` for capture, search, and ingestion settings. There is
no default plugin character cap on the server-rendered text. An explicit
`maxContextChars` (or `HYDRADB_MAX_CONTEXT_CHARS`) still limits the hook's inline
block. The query skills instead use the Bash byte budget.

## Data and network

The plugin calls only the HydraDB API (`https://api.hydradb.com`, or the URL in
`HYDRADB_BASE_URL`) with your `HYDRADB_API_KEY`. It sends:

- Each prompt, as the recall query (not when `HYDRADB_AUTO_RECALL=false`).
- Each completed turn (your prompt and the visible agent reply), as a session memory.
- The Markdown files of the workspace (`CLAUDE.md`, `**/*.md`, `**/*.mdx`; not `.git`,
  `node_modules` or build folders), at most 25 files for each sync. To stop this, set
  `HYDRADB_AUTO_INGEST=false`.

Before it sends a prompt or a turn, the plugin replaces text that looks like a
credential with `[REDACTED:...]`.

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
