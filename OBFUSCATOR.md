# Naero Luau Obfuscator Engine (v3.0.0)

Multi-stage AST-based Luau obfuscation engine with deterministic seeded builds, dual-lane entangled integrity verification, masked multi-strategy string protection, varied control-flow dispatch, and the `patorjk.com` Bloody `NAERO` gradient banner.

## Legacy Audit Fixes (v1 `fetched__8__cff34853.lua` → v3.0.0)

| Legacy Weakness | v3.0.0 Upgrade |
|---|---|
| Static checksum seed `19790521` / multiplier `131` in one patchable `if` | Per-build randomized dual-lane integrity digests (exact under IEEE-754 53-bit doubles) with optional keystream entanglement |
| Non-deterministic Cipher envelope (`crypto.randomInt`) ignoring `seed` | `SeededRng` (`xoshiro128**` + 256-bit default entropy, unbiased rejection sampling) threaded through every stage including S-Box and sharding |
| Hardcoded Base64 padding `=` (`61`) & single-blob concat | Randomized non-alphabet pad byte, split alphabet fragments, and per-shard expected length manifest validation |
| Raw unmasked key table & single rolling XOR string decoder | Masked key tables, lazy decode-once memoization, pool slot clearing, and **Mixed** 3-strategy pool (rolling XOR, affine mod-256, nibble-swap XOR) |
| Static `n*n+n` opaque predicate & fixed `while` dispatch | 7 true / 7 false algebraic predicates, 7 exact numeric identities, wide masked state IDs (`1100..9899`), and randomized `while` / `repeat..until` dispatch |
| Single `loadstring` call keeping intermediate tables alive | Pre-exec table scrubbing (`inv`, `keyTbl`, `alphaMap`, `shards`, `bytes`, `out`, `env`) + safe `pcall` error handling, plus **Direct AST** mode (zero `loadstring`) |

## Honest Limitations

- Client-side transforms and encodings deter casual static extraction; they are **not** unbreakable cryptographic encryption.
- In `envelope` runtime mode, the reconstructed source exists briefly in memory when passed to `loadstring`/`load`. Use `runtimeMode: 'ast_direct'` to eliminate `loadstring` completely.
- Offline client-side integrity digests detect accidental corruption and casual patching; true authenticity requires server-side signing and secret isolation via `LOADER_SIGNING_SECRET` / **Publish Server-Sided**.

## Protection Tiers

| Tier (`profile`) | Identifiers | Strings | Constants | Control Flow | Runtime | Integrity |
|---|---|---|---|---|---|---|
| **Light** (`light` / `basic`) | Short (`_a`) | Byte escapes | Off | Off | Direct AST (no `loadstring`) | Off |
| **Strong** (`strong` / `advanced`) | Hex (`_0x...`) | Masked lazy pool | 7 math + 4 bool | Varied predicates | Direct AST (no `loadstring`) | Standard dual-lane |
| **Extreme** (`extreme`) | Confused | Mixed 3-strategy pool | 7 math + 4 bool | Masked `while`/`repeat` dispatch | Staged S-Box + CBC Envelope | Entangled dual-lane |
| **Custom** (`custom`) | Selectable | Selectable | Selectable | Selectable | Selectable | Selectable |

## ASCII Banner

`src/lib/obfuscator/banner.ts` defaults to `blood_drip` (exact `patorjk.com` Bloody FIGlet font for `NAERO`) with `ansi24` 24-bit TrueColor gradient mapped to the NAERO Phantom Black palette (`#F5F5F7` → `#B9C0CC` → `#8CABC9` → `#5F6675` → `#36383F`). Also supports `brutalist`, `minimal`, `monochrome` safe fallback, and `block` / `line` comment wrappers.

## Architecture

- `src/lib/obfuscator/lexer.ts`, `parser.ts`, `ast.ts`, `scope.ts`, `codegen.ts` — Full Luau lexer, parser, scope analysis, and code generator.
- `src/lib/obfuscator/prng.ts` — Deterministic `SeededRng` (`xoshiro128**`).
- `src/lib/obfuscator/transforms/identifiers.ts` — Scope-safe local renaming.
- `src/lib/obfuscator/transforms/constants.ts` — 7 exact IEEE-754 numeric identities + 4 boolean identities.
- `src/lib/obfuscator/transforms/strings.ts` — Masked `escape` / `xor` / `pool` / `mixed` (rolling XOR, affine mod-256, nibble-swap XOR) encoder with lazy caching.
- `src/lib/obfuscator/transforms/controlFlow.ts` — Conservative masked dispatch & 7 true / 7 false algebraic predicates.
- `src/lib/cipher-obfuscator.ts` — Staged Envelope runtime v3.0 with randomized padding, dual-lane entangled integrity, and memory scrubbing.
- `src/lib/obfuscator/banner.ts` — Bloody (`patorjk.com`) NAERO Phantom Black 24-bit ANSI gradient banner.
- `src/lib/obfuscator/engine.ts` — 12-stage measured pipeline orchestrator.
- `src/components/fortress/FortressObfuscatorPanel.tsx` — Fortress Obfuscator tab UI with live colored banner preview, audit drawer, example loader, and stage telemetry.

## Commands

```bash
npm run test:obfuscator   # Run full automated obfuscator, integrity, & math test suite
npm run lint              # TypeScript typecheck
npm run build             # Production Vite build
```
