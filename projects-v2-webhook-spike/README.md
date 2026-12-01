# Projects v2 webhook spike (throwaway)

Handoff material to confirm that moving a GitHub Projects v2 card between columns
fires a `projects_v2_item/edited` webhook (with `field_name: "Status"` + `from`/`to`).

**Start here:** read [`CLAUDE-CONTINUE.md`](CLAUDE-CONTINUE.md) — it is self-contained
and written for a fresh session on macOS (lab org `samuelkos17-lab`, no devonfw admin needed).

- `spike-receiver.mjs` — throwaway receiver (Node, `:8787`, logs to `deliveries.jsonl`).
- `deliveries.jsonl` — created at runtime; contains captured payloads.

Do **not** commit this folder (research scratch material).
