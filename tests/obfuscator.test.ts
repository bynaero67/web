import assert from 'node:assert/strict';
import {
  ObfuscatorError,
  SeededRng,
  buildNaeroBanner,
  buildNumberExpr,
  decodeLuaStringBytes,
  encodeAffine,
  encodeNibbleXor,
  encodeRollingXor,
  lexLuau,
  obfuscateLuau,
  parseLuau,
} from '../src/lib/obfuscator/index.ts';
import { computeDualLaneDigest, obfuscateWithCipher } from '../src/lib/cipher-obfuscator.ts';
import {
  buildLoaderManifest,
  sanitizeValidationNonce,
  signValidationReceipt,
} from '../src/lib/loader-integrity.ts';

interface TestCase {
  name: string;
  run: () => void;
}

const tests: TestCase[] = [
  {
    name: 'locals, shadowing, and nested functions',
    run: () => {
      const src = `
        local x = 10
        local function outer(a)
          local x = a + 1
          local function inner(b)
            return x + b
          end
          return inner(5)
        end
        return outer(x)
      `;
      const res = obfuscateLuau(src, { profile: 'advanced', seed: 'nest-1' });
      assert.equal(res.validationPassed, true);
      assert.ok(res.stats.identifiersRenamed >= 4);
      assert.doesNotMatch(res.code, /\bouter\b|\binner\b/);
    },
  },
  {
    name: 'tables, metatables, and colon methods preserve property/method names',
    run: () => {
      const src = `
        local Widget = {}
        Widget.__index = Widget
        function Widget.new(title)
          return setmetatable({ title = title, count = 0 }, Widget)
        end
        function Widget:increment(delta)
          self.count += delta
          return self.count
        end
        local item = Widget.new("Naero")
        return item:increment(3)
      `;
      const res = obfuscateLuau(src, {
        profile: 'custom',
        outputFormat: 'readable',
        transforms: {
          renameIdentifiers: true,
          identifierStyle: 'short',
          protectStrings: false,
          protectConstants: false,
          constantBooleans: false,
          opaquePredicates: false,
          controlFlowFlattening: false,
          cipherEnvelope: false,
        },
        banner: { enabled: false },
      });
      assert.equal(res.validationPassed, true);
      assert.match(res.code, /\.__index/);
      assert.match(res.code, /:increment/);
      assert.match(res.code, /\bself\.count\s*\+=/);
      assert.doesNotMatch(res.code, /\bWidget\b/);
    },
  },
  {
    name: 'closures and upvalue captures across nested scopes',
    run: () => {
      const src = `
        local function makeCounter(start)
          local value = start or 0
          return function(step)
            value = value + (step or 1)
            return value
          end
        end
        local counter = makeCounter(10)
        return counter(2), counter(3)
      `;
      const res = obfuscateLuau(src, { profile: 'extreme', seed: 'closure-seed' });
      assert.equal(res.validationPassed, true);
      assert.ok(res.obfuscatedBytes > res.originalBytes);
      assert.equal(res.integrity.outputSha256.length, 64);
    },
  },
  {
    name: 'varargs and multiple return values',
    run: () => {
      const src = `
        local function pack(...)
          local args = { ... }
          return args[1], args[2], #args
        end
        local a, b, n = pack("alpha", "beta", "gamma")
        return a, b, n
      `;
      const res = obfuscateLuau(src, {
        profile: 'custom',
        transforms: {
          renameIdentifiers: true,
          protectStrings: true,
          stringEncoding: 'pool',
          opaquePredicates: true,
          controlFlowFlattening: true,
          cipherEnvelope: false,
        },
      });
      assert.equal(res.validationPassed, true);
      assert.match(res.code, /\.\.\./);
    },
  },
  {
    name: 'coroutines, pcall, xpcall error handling',
    run: () => {
      const src = `
        local co = coroutine.create(function(x)
          local ok, res = pcall(function()
            if x < 0 then error("negative") end
            return x * 2
          end)
          coroutine.yield(ok, res)
          return "done"
        end)
        local ok1, ok2, val = coroutine.resume(co, 21)
        return ok1, ok2, val
      `;
      const res = obfuscateLuau(src, { profile: 'advanced', seed: 'coro-1' });
      assert.equal(res.validationPassed, true);
      assert.match(res.code, /\bcoroutine\.create\b/);
      assert.match(res.code, /\bpcall\b/);
    },
  },
  {
    name: 'loops (for numeric, for generic, while, repeat/until), break, continue',
    run: () => {
      const src = `
        local total = 0
        for i = 1, 10, 1 do
          if i % 2 == 0 then continue end
          if i > 7 then break end
          total += i
        end
        local list = { 1, 2, 3 }
        for _, v in ipairs(list) do
          total += v
        end
        while total < 20 do
          total += 1
        end
        local done = false
        repeat
          done = true
        until done
        return total, done
      `;
      const res = obfuscateLuau(src, {
        profile: 'custom',
        transforms: {
          renameIdentifiers: true,
          protectStrings: true,
          stringEncoding: 'xor',
          protectConstants: true,
          constantBooleans: true,
          opaquePredicates: true,
          controlFlowFlattening: true,
          cipherEnvelope: false,
        },
      });
      assert.equal(res.validationPassed, true);
      assert.match(res.code, /\bcontinue\b/);
      assert.match(res.code, /\bbreak\b/);
      assert.match(res.code, /\brepeat\b/);
      assert.match(res.code, /\buntil\b/);
    },
  },
  {
    name: 'conditionals and Luau if-then-else expressions',
    run: () => {
      const src = `
        local score = 88
        local grade = if score >= 90 then "A" elseif score >= 80 then "B" else "C"
        if grade == "A" then
          return 1
        elseif grade == "B" then
          return 2
        else
          return 3
        end
      `;
      const res = obfuscateLuau(src, {
        profile: 'advanced',
        transforms: { cipherEnvelope: false },
      });
      assert.equal(res.validationPassed, true);
    },
  },
  {
    name: 'string escapes, unicode, long strings, and empty strings decode losslessly',
    run: () => {
      const src = `
        local s1 = "hello\\nworld\\t\\x41\\u{2603}"
        local s2 = 'it\\'s ok'
        local s3 = [=[multi\nline [brackets] inside]=]
        local s4 = ""
        return s1, s2, s3, s4
      `;
      const lexed = lexLuau(src);
      const strTokens = lexed.tokens.filter((t) => t.type === 'string');
      assert.equal(strTokens.length, 4);
      const decoded1 = Buffer.from(decodeLuaStringBytes(strTokens[0])!).toString('utf8');
      assert.equal(decoded1, 'hello\nworld\tA\u2603');
      const decoded2 = Buffer.from(decodeLuaStringBytes(strTokens[1])!).toString('utf8');
      assert.equal(decoded2, "it's ok");
      const decoded3 = Buffer.from(decodeLuaStringBytes(strTokens[2])!).toString('utf8');
      assert.equal(decoded3, 'multi\nline [brackets] inside');
      const decoded4 = decodeLuaStringBytes(strTokens[3])!;
      assert.equal(decoded4.length, 0);

      const res = obfuscateLuau(src, { profile: 'basic' });
      assert.equal(res.validationPassed, true);
      assert.equal(res.stats.stringsProtected, 3); // empty string intentionally kept minimal
    },
  },
  {
    name: 'numeric edge cases (hex, binary, underscores, floats, zero)',
    run: () => {
      const src = `
        local a = 0
        local b = -0
        local c = 1_000_000
        local d = 0xFF
        local e = 0b1010
        local f = 3.25
        local g = 1e-4
        return a, b, c, d, e, f, g
      `;
      const res = obfuscateLuau(src, {
        profile: 'custom',
        transforms: {
          renameIdentifiers: true,
          protectConstants: true,
          constantBooleans: false,
          protectStrings: false,
          opaquePredicates: false,
          controlFlowFlattening: false,
          cipherEnvelope: false,
        },
        banner: { enabled: false },
      });
      assert.equal(res.validationPassed, true);
      assert.ok(res.stats.constantsProtected >= 5);
    },
  },
  {
    name: 'Roblox API globals and Luau type annotations',
    run: () => {
      const src = `
        type Config = { enabled: boolean, speed: number }
        local Players = game:GetService("Players")
        local cfg: Config = { enabled = true, speed = 16 }
        local function apply(p: any): boolean
          return p ~= nil and cfg.enabled
        end
        return apply(Players.LocalPlayer)
      `;
      const res = obfuscateLuau(src, { profile: 'advanced', seed: 'roblox-1' });
      assert.equal(res.validationPassed, true);
      assert.match(res.code, /\bgame:GetService\b/);
      assert.ok(res.stats.typeAnnotationsStripped >= 2);
      assert.ok(res.warnings.some((w) => w.includes('type annotation')));
    },
  },
  {
    name: 'determinism with same seed produces identical output',
    run: () => {
      const src = `local a = "secret" local b = 42 return a, b`;
      const r1 = obfuscateLuau(src, { profile: 'advanced', seed: 'fixed-seed-xyz' });
      const r2 = obfuscateLuau(src, { profile: 'advanced', seed: 'fixed-seed-xyz' });
      assert.equal(r1.code, r2.code);
      assert.equal(r1.integrity.outputSha256, r2.integrity.outputSha256);
    },
  },
  {
    name: 'all 4 profiles produce valid Luau with distinct layers',
    run: () => {
      const src = `
        local msg = "Naero"
        local x = 10
        x = x + 5
        return msg, x
      `;
      const basic = obfuscateLuau(src, { profile: 'basic', seed: 'p1' });
      const advanced = obfuscateLuau(src, { profile: 'advanced', seed: 'p1' });
      const extreme = obfuscateLuau(src, { profile: 'extreme', seed: 'p1' });
      const custom = obfuscateLuau(src, {
        profile: 'custom',
        seed: 'p1',
        transforms: {
          renameIdentifiers: true,
          protectStrings: true,
          stringEncoding: 'pool',
          protectConstants: true,
          controlFlowFlattening: true,
          cipherEnvelope: false,
        },
      });
      assert.ok(basic.validationPassed && advanced.validationPassed && extreme.validationPassed && custom.validationPassed);
      assert.notEqual(basic.code, advanced.code);
      assert.notEqual(advanced.code, extreme.code);
      assert.notEqual(custom.code, extreme.code);
      assert.ok(extreme.layersApplied.some((l) => l.includes('Envelope')));
    },
  },
  {
    name: 'brutalist banner (ANSI 24-bit & monochrome) never breaks Luau syntax',
    run: () => {
      for (const style of ['brutalist', 'blood_drip', 'minimal'] as const) {
        for (const colorMode of ['ansi24', 'monochrome'] as const) {
          for (const commentMode of ['block', 'line'] as const) {
            const built = buildNaeroBanner(
              {
                enabled: true,
                style,
                colorMode,
                commentMode,
                includeMetadata: true,
                watermark: 'test ]=] breakout attempt',
              },
              { version: '2.4.0', profile: 'extreme', engineVersion: '2.4.0', shortHash: 'abcd1234' }
            );
            const full = `${built.commentText}\nreturn true`;
            const parsed = parseLuau(full);
            assert.equal(parsed.statementCount, 1);
            if (colorMode === 'ansi24') {
              assert.ok(built.commentText.includes('\x1b[38;2;'));
              assert.ok(built.commentText.includes('\x1b[0m'));
            } else {
              assert.ok(!built.commentText.includes('\x1b['));
            }
          }
        }
      }
    },
  },
  {
    name: 'rejects invalid syntax, empty input, oversized input, and invalid config cleanly',
    run: () => {
      assert.throws(() => obfuscateLuau('   '), (err: unknown) => err instanceof ObfuscatorError && err.code === 'EMPTY_INPUT');
      assert.throws(() => obfuscateLuau('local = 123'), (err: unknown) => err instanceof ObfuscatorError && err.code === 'PARSE_ERROR' && Boolean(err.location));
      assert.throws(
        () => obfuscateLuau('return 1', { shardCount: 99 }),
        (err: unknown) => err instanceof ObfuscatorError && err.code === 'INVALID_CONFIG'
      );
      assert.throws(
        () => obfuscateLuau('local x = "' + 'a'.repeat(200) + '"', { maxBytes: 128 }),
        (err: unknown) => err instanceof ObfuscatorError && err.code === 'INPUT_TOO_LARGE'
      );
    },
  },
  {
    name: 'large script stress test (500 functions)',
    run: () => {
      const parts: string[] = ['local sum = 0'];
      for (let i = 0; i < 500; i++) {
        parts.push(`local function fn_${i}(v) return v + ${i} end sum = fn_${i}(sum)`);
      }
      parts.push('return sum');
      const src = parts.join('\n');
      const res = obfuscateLuau(src, { profile: 'advanced', seed: 'stress-500' });
      assert.equal(res.validationPassed, true);
      assert.equal(res.stats.identifiersRenamed, 1001);
    },
  },
  {
    name: 'loader integrity manifest and validation receipt signing',
    run: () => {
      const manifest = buildLoaderManifest({
        version: '2.0.0',
        minLoaderVersion: '1.5.0',
        requireValidKey: true,
        autoObfuscate: true,
        checksum: 'deadbeef',
        sourceCode: 'return true',
        endpointUrl: 'https://naero.cyou/api/loader',
      });
      assert.equal(manifest.algorithm, 'HMAC-SHA256');
      assert.equal(manifest.signature.length, 64);
      assert.equal(manifest.payloadSha256?.length, 64);
      assert.equal(sanitizeValidationNonce('abc-123_XYZ9'), 'abc-123_XYZ9');
      assert.equal(sanitizeValidationNonce('bad!'), null);
      const receipt = signValidationReceipt({
        valid: true,
        status: 'valid',
        tier: 'pro',
        expiresAt: null,
        nonce: 'abc-123_XYZ9',
        loaderVersion: '2.0.0',
        serverTime: new Date().toISOString(),
      });
      assert.equal(receipt.integrityToken.length, 64);
    },
  },
  {
    name: 'v3.0 extreme envelope builds are deterministic with same seed and vary without seed',
    run: () => {
      const src = `local key = "naero-v3" local n = 1337 return key, n`;
      const a = obfuscateLuau(src, { profile: 'extreme', seed: 'repro-seed-v3' });
      const b = obfuscateLuau(src, { profile: 'extreme', seed: 'repro-seed-v3' });
      const c = obfuscateLuau(src, { profile: 'extreme', seed: 'other-seed-v3' });
      assert.equal(a.code, b.code);
      assert.equal(a.integrity.outputSha256, b.integrity.outputSha256);
      assert.notEqual(a.code, c.code);
      assert.equal(a.runtimeMode, 'envelope');
      assert.equal(a.integrityMode, 'entangled');
    },
  },
  {
    name: 'v3.0 eliminates legacy static checksum (19790521) and Base64 pad (61) signatures',
    run: () => {
      const src = `local msg = "legacy-audit-check" return msg`;
      const wrapped = obfuscateWithCipher(src, {
        preset: 'extreme',
        integrityMode: 'entangled',
        rng: new SeededRng('audit-seed'),
      });
      assert.ok(!wrapped.code.includes('19790521'), 'Must not contain static legacy seed 19790521');
      assert.ok(!wrapped.code.includes('~=61'), 'Must not contain hardcoded ASCII "=" (61) pad check');
      assert.ok(wrapped.code.includes('pcall'), 'Envelope must protect loadstring compile with pcall');
    },
  },
  {
    name: 'v3.0 dual-lane entangled integrity rejects corrupted byte flips and shifts IV',
    run: () => {
      const payload = Buffer.from('local secret = "verify-me" return secret', 'utf8');
      const params = {
        seedA: 314159,
        mulA: 733,
        modA: 2147483647,
        seedB: 271828,
        mulB: 919,
        modB: 2147483629,
      };
      const clean = computeDualLaneDigest(payload, params);
      const tampered = Uint8Array.from(payload);
      tampered[5] = tampered[5] ^ 0x01;
      const dirty = computeDualLaneDigest(tampered, params);
      assert.notEqual(clean.laneA, dirty.laneA);
      assert.notEqual(clean.laneB, dirty.laneB);
      assert.notEqual(clean.entangleByte, dirty.entangleByte);
    },
  },
  {
    name: 'v3.0 mixed 3-strategy string encoders invert losslessly over Unicode and binary bytes',
    run: () => {
      const samples = [
        'Hello, Naero! 🔥🚀',
        'line1\nline2\t"quoted"\\slash',
        '\x00\x01\x7f\x80\xff',
        '',
      ];
      const key = Uint8Array.from([41, 83, 127, 169, 211, 29, 73]);
      const salt = 17;
      const affineMul = 37;
      // Find modular inverse mod 256
      let affineInv = 1;
      while ((affineMul * affineInv) % 256 !== 1) affineInv += 2;

      for (const s of samples) {
        const raw = new Uint8Array(Buffer.from(s, 'utf8'));
        // 1. Rolling XOR
        const xEnc = encodeRollingXor(raw, key, salt);
        const xDec = new Uint8Array(xEnc.length);
        for (let i = 0; i < xEnc.length; i++) {
          xDec[i] = (xEnc[i] ^ ((key[i % key.length] + i * salt) & 0xff)) & 0xff;
        }
        assert.deepEqual(Buffer.from(xDec), Buffer.from(raw));

        // 2. Affine mod 256
        const aEnc = encodeAffine(raw, key, affineMul, salt);
        const aDec = new Uint8Array(aEnc.length);
        for (let i = 0; i < aEnc.length; i++) {
          const k = (key[i % key.length] + i * salt) & 0xff;
          aDec[i] = ((((aEnc[i] - k) % 256) + 256) % 256 * affineInv) % 256;
        }
        assert.deepEqual(Buffer.from(aDec), Buffer.from(raw));

        // 3. Nibble-swap XOR
        const nEnc = encodeNibbleXor(raw, key, salt);
        const nDec = new Uint8Array(nEnc.length);
        for (let i = 0; i < nEnc.length; i++) {
          const t = (nEnc[i] ^ ((key[i % key.length] + i * salt) & 0xff)) & 0xff;
          nDec[i] = (((t % 16) * 16) + ((t - (t % 16)) / 16)) & 0xff;
        }
        assert.deepEqual(Buffer.from(nDec), Buffer.from(raw));
      }
    },
  },
  {
    name: 'v3.0 all 7 constant protection templates preserve exact IEEE-754 values',
    run: () => {
      const rng = new SeededRng('const-math-check');
      const nums = [0, 1, -1, 42, 255, 1337, -9999, 123456, 0.5, 1.25, -3.75];
      for (const intensity of [1, 2, 3] as const) {
        for (const n of nums) {
          for (let trial = 0; trial < 8; trial++) {
            const expr = buildNumberExpr(n, intensity, rng);
            if (!expr) continue;
            // Safe evaluation of pure numeric arithmetic generated internally
            assert.match(expr, /^[0-9+\-*/%().\s]+$/);
            const evaluated = Function(`"use strict"; return (${expr});`)() as number;
            assert.equal(evaluated, n, `Mismatch for ${n} (intensity ${intensity}): ${expr} => ${evaluated}`);
          }
        }
      }
    },
  },
  {
    name: 'v3.0 Light/Strong/Extreme aliases & Direct AST mode emit zero loadstring calls',
    run: () => {
      const src = `local msg = "direct-ast" local v = 99 return msg, v`;
      const light = obfuscateLuau(src, { profile: 'light', seed: 'tier-1' });
      const strong = obfuscateLuau(src, { profile: 'strong', seed: 'tier-1' });
      const extreme = obfuscateLuau(src, { profile: 'extreme', seed: 'tier-1' });
      assert.equal(light.profile, 'basic');
      assert.equal(strong.profile, 'advanced');
      assert.equal(light.runtimeMode, 'ast_direct');
      assert.equal(strong.runtimeMode, 'ast_direct');
      assert.equal(extreme.runtimeMode, 'envelope');
      assert.ok(!light.code.includes('loadstring'));
      assert.ok(!strong.code.includes('loadstring'));
      assert.ok(strong.layersApplied.some((l) => l.includes('Direct AST')));
      console.log(
        `  [bench] Light=${light.obfuscatedBytes}B/${light.totalDurationMs}ms | Strong=${strong.obfuscatedBytes}B/${strong.totalDurationMs}ms | Extreme=${extreme.obfuscatedBytes}B/${extreme.totalDurationMs}ms`
      );
    },
  },
];

let passed = 0;
let failed = 0;

for (const t of tests) {
  try {
    t.run();
    passed++;
    console.log(`PASS  ${t.name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL  ${t.name}`);
    console.error(err);
  }
}

console.log(`\nSummary: ${passed} passed, ${failed} failed, ${tests.length} total`);
if (failed > 0) process.exit(1);
