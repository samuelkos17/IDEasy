# Continue here: GitHub Projects v2 "column moved" webhook spike (macOS)

You are continuing a research spike. Read this whole file first; it is self-contained.
The goal is to **confirm with a real payload** that moving a Projects **v2** card between
columns fires a `projects_v2_item` webhook with `action: "edited"`,
`changes.field_value.field_name == "Status"`, and the old/new column names in `from`/`to`.
One good delivery = the whole event-based design is buildable.

## Why this machine / why a spike

The production reconciler currently runs on a GitLab clock (unreliable GitHub `schedule`
trigger was removed). We want to make it event-driven (fast reaction when a card moves
between columns). Whether GitHub even *emits* that event for a column move is the open
question this spike answers.

The spike must run on a machine whose **DNS is not intercepted by a corporate firewall**.
The original dev machine poisons all `argotunnel.com` records (TXT/SRV/A all return a bogus
A `203.191.35.125`), which makes **cloudflared** fail its edge-region discovery
(`expected at least 2 Cloudflare Regions regions, but SRV only returned 0`) and hard-exit —
no flag workaround exists. A normal/home-network macOS box does **not** have that problem,
so cloudflared works there. That's why you're here.

### Background facts (already verified, don't re-derive)

- `projects_v2_item` is a **public preview** webhook event ("subject to change").
- Actions: `archived, converted, created, deleted, edited, reordered, restored`.
- A column move changes the single-select `Status` field → fires **`edited`** with
  `changes.field_value { field_name, from, to }` (old/new column). `reordered` also fires
  on moves; pure in-column drags are harmless noise (the reconciler is idempotent).
- **Availability is `organization` only** — there is NO repo-level or user-level webhook
  that can receive `projects_v2_item`. You cannot run this against a repo you own.
  It *can* be subscribed via a **GitHub App** with org-level `Projects: read` too.
  Authoritative action list: `github/docs` repo `src/webhooks/data/fpt/projects_v2_item.json`.
- Our target board (IDEasy) is devonfw **org** project, node id `PVT_kwDOAHcQlc4AVnwH`.
  But for the spike we use a **lab org** we control — the payload *shape* is what matters;
  the `project_node_id` will differ and is irrelevant to the spike.

### The lab org

- GitHub org: **`samuelkos17-lab`** (owned by the user `samuelkos17`; they are the org admin).
- This lets the user create the org webhook themselves (the only admin-gated step), so no
  devonfw org-admin / PL is needed for the spike.

### What you have in this folder

- `spike-receiver.mjs` — the throwaway receiver (Node http server on `:8787`, appends every
  POST to `deliveries.jsonl` next to the script, prints a summary). No signature verification
  (throwaway).
- `CLAUDE-CONTINUE.md` — this file.

## Prereqs (one-time, macOS)

```
node --version        # any recent Node; otherwise: brew install node
brew install cloudflared
gh --version          # for the API fallbacks; gh auth login if not logged in as samuelkos17
```

## Run sheet

### 1. Board
1. GitHub → **Your projects** → **New project** → scope to the **`samuelkos17-lab`** org.
2. Layout: **Table**. It ships with a default single-select **Status** field
   (columns *Todo / In progress / Done*). Rename values to 🆕 New / 🏗 In progress if you like.
3. Add at least one card (e.g. "spike test card").

### 2. Receiver (terminal 1)
```
node projects-v2-webhook-spike/spike-receiver.mjs
```
Expect: `Spike receiver listening on http://localhost:8787`.
Leave it running the whole time. (Deliveries accumulate in
`projects-v2-webhook-spike/deliveries.jsonl`.)

### 3. Tunnel (terminal 2)
```
cloudflared tunnel --url http://localhost:8787
```
Copy the `https://xxxx.trycloudflare.com` URL it prints.
**Self-check** the chain end-to-end (should print `ok`, not `530`):
```
curl -s -X POST https://xxxx.trycloudflare.com -d '{}'
```
If it 530s, wait ~10s and retry (edge propagation right after URL print). If it persists, the
tunnel didn't actually connect — re-run and watch its log for a clean connect.

### 4. Webhook in the lab org
`github.com/orgs/samuelkos17-lab/settings/webhooks` → **Add webhook**:
- **Payload URL**: `https://xxxx.trycloudflare.com`
- **Content type**: `application/json`
- **Secret**: `spike`
- **Events**: choose **`projects_v2_item`**
- Save.

**Fork point** — if `projects_v2_item` is NOT selectable in the UI, subscribe via API
(needs a token with `admin:org_hook`):
```
gh api -X POST /orgs/samuelkos17-lab/hooks \
  -f "config[url]=https://xxxx.trycloudflare.com" \
  -f "config[secret]=spike" -f "config[active]=true" \
  -f "events[]=projects_v2_item"
```
If the **API also rejects** the event → finding: **a GitHub App is required**
(org `Projects: read`). Register one and install it on `samuelkos17-lab`. Either way the
spike's decision question is answered.

### 5. Fire the events
On the lab board, move the test card **column → column** (e.g. Todo → In progress), then back.
Two moves = two data points.

### 6. Read the results
- Terminal 1 summaries + `projects-v2-webhook-spike/deliveries.jsonl`.
- ✅ **SUCCESS** = at least one delivery with:
  `event == projects_v2_item`, `action == edited`,
  `changes.field_value.field_name == "Status"`, real column names in `from`/`to`.
  (A `reordered` delivery alongside is expected/irrelevant.)

### 6b. Forensics (if nothing arrived but the hook is active)
GitHub stores deliveries server-side, so you can inspect even if the receiver was down:
```
gh api /orgs/samuelkos17-lab/hooks --jq '.[] | {id, url: .config.url, active: .config.active}'
gh api "/orgs/samuelkos17-lab/hooks/<HOOK_ID>/deliveries" --jq '.[] | [.timestamp,.status,.event]|@tsv'
gh api -H "X-GitHub-Delivery: <DELIVERY_ID>" \
  "/orgs/samuelkos17-lab/hooks/<HOOK_ID>/deliveries/<DELIVERY_ID>/attempts?secret=spike" \
  --jq '.attempts[0].payload'
# redeliver if the receiver was down when it fired:
gh api -X POST "/orgs/samuelkos17-lab/hooks/<HOOK_ID>/deliveries/<DELIVERY_ID>/attempts"
```

### 7. Teardown
Delete the webhook (same settings page), Ctrl+C both terminals.

## Success criteria / decisions

- ✅ ≥1 `edited` + `field_name == "Status"` + real `from`/`to` → **event-based CONFIRMED**.
  Next (drafted later): ~20-line production receiver (signature check, filters
  `field_name=="Status"` + `sender != bot` + board `project_node_id == PVT_kwDOAHcQlc4AVnwH`)
  → `POST /repos/devonfw/IDEasy/dispatches {"event":"column-moved", client_payload}`
  → workflow `on: repository_dispatch: types: [column-moved]` (kill-switch gated), GitLab poll
  relaxed to an hourly safety net.
- ❌ Zero deliveries with an active hook → run the 6b forensics; still nothing → GitHub App
  required (org `Projects: read`) or the event doesn't fire on column moves → decide
  App route vs. faster poll.
- If `projects_v2_item` isn't subscribable at all (UI + API) → **GitHub App required**
  (already known/expected for production regardless).

## Gotchas learned (from the original machine)

- **Corporate DNS poisons `argotunnel.com`** (TXT/SRV/A → `203.191.35.125`) → cloudflared
  can't do region discovery and exits with `SRV only returned 0`. `--proxy-dns`,
  `--proxy-dns-upstream https://.../dns-query`, and `--region <x>` all FAILED (the Go
  resolver still hits the poisoned UDP path). On a clean network this does not happen.
- `projects_v2_item` availability is `organization`-only — cannot be done on a personal
  repo/fork. Hence the lab org.
- GitHub's own docs web page renders only the *default* action per event; the authoritative
  full list is the `github/docs` data JSON (link above).
- Node on the original (Windows) machine is IDEasy-managed; on macOS just use `node`
  from PATH (Homebrew).

## Repo/commit conventions (only if you end up committing anything)

- Commit format: `#«issue-id»: «describe your change»` — NO AI co-author/attribution
  trailers (AGENTS.md forbids AI attribution).
- Do NOT auto-commit; leave changes in the working tree.
- This spike folder is throwaway research material — do not commit it unless explicitly asked.
