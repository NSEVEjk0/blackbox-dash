#!/usr/bin/env node

import assert from "node:assert/strict";
import { verifyBundle } from "./verify-bundle.mjs";

const configured = process.env.BASE_URL || process.argv[2] || "http://127.0.0.1:8080/";
const base = new URL(configured.endsWith("/") ? configured : `${configured}/`);
const requireHeaders = /^(1|true|yes)$/i.test(process.env.REQUIRE_HEADERS || "");

async function fetchAsset(path, expectedType) {
  const response = await fetch(new URL(path, base), { redirect: "follow" });
  assert.equal(response.status, 200, `${path} returned HTTP ${response.status}`);
  const contentType = response.headers.get("content-type") || "";
  assert.match(contentType, expectedType, `${path} content-type was ${contentType}`);
  return response;
}

const indexResponse = await fetchAsset("index.html", /^text\/html\b/i);
const index = await indexResponse.text();
for (const required of [
  "app.js",
  "styles.css",
  "verifier.html",
  "favicon.svg",
  "og-image.png",
  "https://github.com/NSEVEjk0/blackbox-dash",
]) {
  assert.ok(index.includes(required), `index.html does not reference ${required}`);
}
assert.ok(index.includes('rel="canonical"'), "index.html is missing a canonical URL");
assert.ok(index.includes('property="og:image"'), "index.html is missing an Open Graph image");
assert.ok(index.includes('name="twitter:card"'), "index.html is missing a Twitter card");
assert.ok(index.includes("MEASURED ON QNX 8.0"), "index.html is missing the measured QNX claim");
assert.ok(!index.includes("PENDING RUNTIME"), "index.html still contains a pending QNX runtime claim");

await fetchAsset("styles.css", /^text\/css\b/i);
const app = await (await fetchAsset("app.js", /(?:java|ecma)script\b/i)).text();
assert.ok(app.includes("engine.wasm"), "app.js does not load engine.wasm");
assert.ok(app.includes("QNX SDP 8.0"), "app.js is missing the measured QNX build claim");
assert.ok(!app.includes("does not have the QNX SDP license"), "app.js still contains a stale unverified QNX claim");
const verifierResponse = await fetchAsset("verifier.html", /^text\/html\b/i);
const verifier = await verifierResponse.text();
assert.ok(verifier.includes('rel="canonical"'), "verifier.html is missing a canonical URL");
assert.ok(verifier.includes("https://github.com/NSEVEjk0/blackbox-dash"), "verifier.html is missing the source link");
await fetchAsset("verifier.js", /(?:java|ecma)script\b/i);
await fetchAsset("favicon.svg", /^image\/svg\+xml\b/i);
const ogImage = await fetchAsset("og-image.png", /^image\/png\b/i);
assert.ok((await ogImage.arrayBuffer()).byteLength > 10_000, "og-image.png is unexpectedly small");

const robots = await (await fetchAsset("robots.txt", /^text\/plain\b/i)).text();
assert.match(robots, /Sitemap: https:\/\/blackbox-dash\.vercel\.app\/sitemap\.xml/, "robots.txt has no sitemap");
const sitemap = await (await fetchAsset("sitemap.xml", /(?:application|text)\/xml\b/i)).text();
assert.ok(sitemap.includes("https://blackbox-dash.vercel.app/verifier.html"), "sitemap is missing the verifier");

const wasmResponse = await fetchAsset("engine.wasm", /^application\/wasm\b/i);
const wasm = new Uint8Array(await wasmResponse.arrayBuffer());
assert.deepEqual([...wasm.subarray(0, 4)], [0x00, 0x61, 0x73, 0x6d], "engine.wasm is not a WebAssembly module");
assert.ok(wasm.length > 1000, "engine.wasm is unexpectedly small");

const clean = await (await fetchAsset("samples/clean.json", /^application\/json\b/i)).json();
const tampered = await (await fetchAsset("samples/tampered.json", /^application\/json\b/i)).json();
const cleanResult = verifyBundle(clean);
const tamperedResult = verifyBundle(tampered);
assert.equal(cleanResult.ok, true, cleanResult.errors.join("; "));
assert.equal(tamperedResult.ok, false, "tampered sample was accepted");
assert.equal(tamperedResult.checks.payloadDigests, false, "tampered sample did not fail the payload check");

if (requireHeaders) {
  const csp = indexResponse.headers.get("content-security-policy") || "";
  assert.match(csp, /default-src 'self'/, "CSP is missing default-src 'self'");
  assert.match(csp, /wasm-unsafe-eval/, "CSP does not permit WebAssembly");
  assert.match(csp, /frame-ancestors 'none'/, "CSP does not block framing");
  assert.equal(indexResponse.headers.get("x-content-type-options"), "nosniff");
  assert.match(indexResponse.headers.get("permissions-policy") || "", /camera=\(self\)/);
  assert.match(indexResponse.headers.get("permissions-policy") || "", /microphone=\(\)/);
  assert.match(wasmResponse.headers.get("cache-control") || "", /must-revalidate/);
}

console.log(`site check: ok (${base.href}${requireHeaders ? ", headers enforced" : ", local headers not required"})`);
