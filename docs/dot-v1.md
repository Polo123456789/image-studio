# Dot API v1

Dot creates ordinary editable Studio drafts and explicitly starts one initial image batch. It cannot review, approve, finalize, regenerate, upload, publish, edit settings, access backups, list projects, read arbitrary projects, or download originals. Ordinary human Studio remains available.

## Required deployment boundary

**Do not enable Dot until ingress isolation is verified.** Studio currently has no general human authentication middleware. A client can omit its Dot token and access any human endpoint that the network exposes. The token guard alone cannot isolate that client.

Provide a dedicated private HTTPS ingress exposing only the five operations below. Independently prevent the Dot execution context from reaching the unrestricted human origin, backend listener, uploads, and all other Studio routes. If the human browser on the same computer can reach Studio, use a separate restricted client identity or local execution boundary; machine membership alone is insufficient. Keep the human review origin available to the operator. Restrict backend access to the ingress, strip client-supplied forwarding headers, and set the trusted HTTPS forwarding protocol at TLS termination. The API rejects requests whose effective protocol is not HTTPS. No cookie, origin, forwarded identity, or machine identity authorizes Dot.

This change supplies application scope guards only. It makes no listener, network policy, LAN, cloud, or ingress changes. Verify denial of both credentialed and uncredentialed access from the actual Dot context to every non-Dot route and direct backend address before enabling. No real provider or ingress test is included.

Server-only environment:

| Variable | Value |
| --- | --- |
| `IMAGE_STUDIO_DOT_ENABLED` | Only literal `1` enables Dot |
| `IMAGE_STUDIO_DOT_TOKEN_SHA256` | Lowercase SHA-256 hex digest of the complete bearer token |
| `IMAGE_STUDIO_DB_PATH` | Existing SQLite override |
| `IMAGE_STUDIO_UPLOADS_ROOT` | Existing uploads override |
| `GEMINI_API_KEY` | Existing fallback after stored server settings |

Provision a token consisting of `dot_v1_` and 64 cryptographically random lowercase hex characters. Supply credentials outside source control. Digest comparison is constant time. Rotation preserves the fixed `dot-owner` principal, ownership, receipts, and quota. Invalid server configuration and disabled Dot return 404 for the entire namespace. Enabled Dot rejects invalid credentials with 401. Dot-prefixed, malformed, and duplicate authorization headers are rejected before non-Dot handlers. Human requests without credentials retain their existing behavior.

Apply the generated migration using the normal deployment procedure while Dot is disabled. Backups include both Dot tables. Staged restores recognize the previous supported schemas and upgrade them. **Restoring an older snapshot rolls back receipts and spending history. Keep Dot disabled after a rollback until outstanding claims and the current Guatemala day's budget are reconciled.** Receipts are retained indefinitely. Do not delete Dot ownership or receipts through ordinary project operations; foreign keys do not cascade. Deployment assumes one application process for maintenance/backup coordination, as in the existing application; SQLite claim and quota enforcement work across processes sharing that database. Shared files must remain available to that process.

## HTTP

Base path: `/api/dot/v1`. HTTPS only. JSON is UTF-8, with camelCase keys. Every request requires exactly one `Authorization: Bearer <token>`. Both POSTs require `Content-Type: application/json` (optional `charset=utf-8`) and exactly one `Idempotency-Key: <UUIDv4>`. All responses have `Cache-Control: no-store`. POST JSON is limited to 32 KiB, including chunked bodies. Unknown keys, type coercion, unknown query parameters, and duplicate query parameters are rejected.

| Method | Path | Success |
| --- | --- | --- |
| GET | `/assets` | 200 |
| GET | `/assets/{id}/thumbnail?hash={sha256}` | 200 |
| POST | `/campaigns` | 201; replay 200 |
| GET | `/campaigns/{slug}` | 200 |
| POST | `/campaigns/{slug}/start` | 200; concurrent running replay 202 |

No other Dot operations exist. Unknown routes return 404; unsupported methods on recognized paths return 405. Unknown and non-owned campaigns are indistinguishable 404s.

### Catalog and thumbnails

`GET /assets?q=producto&brandId=7&after=42&limit=20`

All query parameters are optional. `q` is trimmed, case-insensitive, literal substring search over name, original filename, description, each tag, and brand name (maximum 120 characters). `brandId` is a positive integer; `after` is an exclusive ID cursor, default 0. `limit` defaults to 20, range 1–50. Results are ordered by ID ascending. `nextAfter` is the last emitted ID only when another matching page exists, otherwise null. No original URL or filesystem path is returned.

```json
{"assets":[{"id":43,"name":"Producto presentación azul","originalFileName":"producto-azul.png","brandId":7,"brandName":"Marca","description":"Empaque azul","tags":["producto"],"mimeType":"image/png","hash":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}],"nextAfter":null}
```

`brandId` and `brandName` may be null. The thumbnail endpoint requires the catalog hash to match the row and actual original bytes. It returns JPEG, at most 768×768 and 512 KiB, preserving aspect ratio without cropping or enlargement, with orientation corrected, transparency flattened to white, and metadata stripped. It decodes only the first frame. Supported originals: JPEG, PNG, WebP, GIF; maximum input 20 MiB and 40 megapixels. Corrupt/unsupported images are rejected. Paths must resolve within the asset directory. A missing catalog resource returns 404; changed/deleted selected originals during create/start return 409 `asset_changed`.

### Create

`POST /campaigns`

```json
{
  "brief": {
    "projectName": "Campaña de diciembre",
    "goal": "Aumentar ventas",
    "plainBrief": "Mostrar el producto azul conservando exactamente su empaque.",
    "brandId": 7,
    "mediaChannels": ["Instagram Feed"],
    "aspectRatios": ["4:5"],
    "conceptCount": 2
  },
  "assets": [{"id":43,"hash":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}]
}
```

Every displayed key is required. `brandId` may be null, without inference. The only additional allowed key is optional `brief.resolution`, strictly one of `"1K rapido"`, `"2K estandar"`, or `"4K alta calidad"` (exact spelling, case and spacing; null is invalid). Omission uses Studio’s normal `"1K rapido"` default for new drafts. The validated wire input, canonical fingerprint and CLI journal input must keep an omitted resolution absent; do not insert the default before fingerprinting or journaling. Explicit resolution participates in idempotency, including an explicit default. Existing request keys replay unchanged, and stored drafts retain their selected resolution without migration. See `docs/fixtures/dot-v1/create-resolution.json` for an explicit selection.

Strings are trimmed and must be nonempty: `projectName` ≤120 characters, `goal` ≤200, `plainBrief` ≤6000. `conceptCount` is integer 1 or 2. `mediaChannels` has 1–4 distinct values from `Google Ads`, `Instagram Feed`, `Instagram Stories`, `Facebook Ads`, `TikTok`, `LinkedIn Ads`, `Display Banners`, `Email`. `aspectRatios` has exactly one value from `1:1`, `4:5`, `3:4`, `16:9`, `9:16`, `21:9`. Assets contain 1–4 distinct positive integer IDs and lowercase 64-character SHA-256 hashes, in selection order. The specified brand must exist; global assets are allowed and conflicting known brands are rejected.

```json
{"slug":"campana-de-diciembre","reviewPath":"/studio/campana-de-diciembre/concepts"}
```

Creation never calls the provider. It verifies original bytes, normalizes an ordinary Studio brief with plain mode, the selected resolution or Studio default, pinned asset IDs, resolved brand name or empty string, empty guided fields/style notes, null style IDs, and empty style arrays. Project, ownership, and receipt are created in one immediate transaction. Slugs follow Studio's transliteration/collision suffix rules.

### Start and status

`POST /campaigns/{slug}/start` accepts exactly `{}`. Only this Dot operation generates. The first accepted call runs synchronously; disconnecting the client does not release the operation's maintenance protection or restart it. Concurrent same-key replay returns 202 while running; completed/terminal replay returns 200. A different key after claiming returns 409 `already_started`. GET status never generates.

Both return exactly these keys:

```json
{"slug":"campana-de-diciembre","state":"partial","requestedConcepts":2,"previewCount":1,"errorCode":"preview_failed","reviewPath":"/studio/campana-de-diciembre/concepts","startedAt":"2026-12-16T18:00:00Z","finishedAt":"2026-12-16T18:01:12Z"}
```

Timestamps are UTC ISO 8601 or null (fractional seconds may be present). Counts permanently describe the initial Dot batch, independent of later human work.

| State | Meaning | errorCode |
| --- | --- | --- |
| `draft` | No claim | null |
| `running` | Durable claim, work underway | null |
| `ready` | All requested previews saved | null |
| `partial` | Some previews saved, known shortfall | `preview_failed` |
| `failed` | No Dot previews: known failure, or a human started first | `seed_failed`, `preview_failed` or `human_started` |
| `unknown` | Provider/persistence outcome uncertain; may contain previews | `outcome_unknown` |

All except draft/running are terminal. Clients must inspect state even on HTTP 200. A running claim expires absolutely after 15 minutes and becomes permanently unknown on reconciliation/status access. Provider requests have bounded timeouts and one SDK attempt. Claim ID, state, and deadline fence persistence. There is no automatic provider retry, reclaim, refill, or replacement batch.

Before claiming, start validates provider configuration, latest saved brief and selected originals (retaining original hash pins for unchanged selections), then snapshots verified bytes and metadata. An immediate SQLite transaction rechecks receipt, ownership, draft state, unchanged brief/metadata, absence of historical concepts, and quota before writing the receipt and claim. No provider call occurs before commit. One seed request is followed by at most two sequential image requests: one ratio and one image per concept using shared Studio exploration settings. `1K rapido` and `2K estandar` request 1K and 2K respectively in the existing `final` format mode; `4K alta calidad` requests an initial 1K image in `preview` mode, with 4K available only through manual human finalization. Every Dot concept has null approval and no variant rating, including `final` format mode; format mode does not grant human approval. Both stages receive the exact pinned bytes and a fixed instruction to preserve product, presentation, labels, colors, and packaging without inventing variants. Active styles are queried without seeding. Each successful image and count is committed atomically before the next image.

Budget is **three claimed batches per calendar day in America/Guatemala**, across Dot. Running, ready, partial, failed, and unknown claims all count; no refunds. Replays cost zero. Missing provider configuration, failed preflight and exhausted budget create no start receipt and leave the draft/key reusable. A 429 includes `Retry-After` seconds until next local midnight.

Idempotency fingerprints hash method, canonical path and validated JSON, recursively sorting object keys and preserving array order. A matching receipt is checked before mutable preflight and returns the original campaign identity or current start status. Reusing a key for any different fingerprint returns 409 `idempotency_conflict`.

### Human handoff

Open the returned relative `reviewPath` on the human HTTPS origin without attaching Dot credentials. Human project responses include nullable `dotState`; ordinary projects return null. Opening or saving a Dot project never generates, including after previews have been discarded. Existing Dot projects automatically use the ordinary editable brief and human review/refine/retry/generate-more/finalize controls. Only a running Dot claim temporarily blocks mutations. Human generation on a draft reserves it as `failed / human_started` before the provider call; subsequent Dot starts return `already_started` without quota or receipt, even if human generation fails. Dot status and initial preview counts remain independent of later human work.

Start uses the latest saved text, resolution, styles and asset selections. The claimed brief and generation settings remain fixed for the in-flight batch. Unchanged selections retain their original pins; newly selected assets resolve current hashes and pass the same byte, metadata and brand validation. Brief and metadata are rechecked under the immediate claim. Dot requires plain mode, one of the three exact Studio resolutions, one supported aspect ratio, one to four assets, and one or two concepts no greater than the originally authorized count. Incompatible edits fail preflight without spending; use ordinary human generation for other settings. A lower count becomes the initial batch target at claim. Saving never starts either workflow.

### Errors

```json
{"error":{"code":"asset_changed","message":"El archivo seleccionado cambió."}}
```

Messages are sanitized Spanish and never include raw provider errors, prompts, request bodies, credentials, or internal paths.

| HTTP | Codes |
| --- | --- |
| 400 | `invalid_request`, `invalid_idempotency_key` |
| 401 | `unauthorized` |
| 403 | `forbidden` |
| 404 | `not_found` |
| 405 | `method_not_allowed` |
| 409 | `asset_changed`, `idempotency_conflict`, `already_started`, `campaign_locked` |
| 413 | `too_large` |
| 415 | `unsupported_media_type` |
| 422 | `invalid_reference` |
| 429 | `daily_limit` |
| 500 | `internal_error` |
| 503 | `unavailable`, `provider_unconfigured` |

## Verification

Run `bun run test`, `bun run typecheck`, and `bun run build`. Dot tests migrate disposable SQLite databases and use temporary uploads and fake providers. Node harnesses load the existing better-sqlite3 driver because Bun does not support its native addon. No real provider credentials are required. The separate Python client and its `python3 -m unittest discover` gate belong to its own repository and are not supplied here. Ingress isolation, real provider behavior, production migration, and browser interaction require operator verification separately; do not equate fake-provider tests with those checks.
