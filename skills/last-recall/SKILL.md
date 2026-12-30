---
name: last-recall
description: Show the most recent prompt-hook recall status. Use to debug whether recall ran and what the plugin emitted.
disable-model-invocation: true
allowed-tools: Bash(node *)
---

Inspect the last auto-recall payload recorded by the plugin:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/plugin.mjs" last-recall
```

Summarize:

- whether auto-recall was skipped or executed
- the skip reason, if any
- how many memory and knowledge chunks were returned
- whether the hook emitted an `additionalContext` block
- any recall errors

Grok Build discards allowing prompt-hook output. An emitted block does not mean the model received it. Use `/query` for model-visible results.
