import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  assertNoInlineScript,
  assertPrerenderedRoot,
  assertSafeModelSegment,
  buildSitemapXml,
  localizedAlternates,
  modelShellPath,
  parseAssetReferences,
  renderShell,
  writeHostingFiles,
} from "./build-site-v2.mjs";
import { buildSearchNames } from "./build-site-v2-data.mjs";

const TEMPLATE = `<!doctype html><html><head>
<title>Old title</title>
<meta name="description" content="Old description" />
<link rel="canonical" href="https://models.jixoai.com/" />
<meta property="og:title" content="Old title" />
<meta property="og:description" content="Old description" />
<link rel="stylesheet" href="/assets/index-abc.css" />
</head><body><div id="root"></div><script type="module" src="/assets/index-abc.js"></script></body></html>`;

test("renderShell replaces title, description, canonical and og tags", () => {
  const html = renderShell(TEMPLATE, {
    title: "A & B — models-json",
    description: "A < B",
    canonical: "https://models.jixoai.com/models/a/b/",
  });
  assert.ok(html.includes("<title>A &amp; B — models-json</title>"));
  assert.ok(html.includes('<meta name="description" content="A &lt; B" />'));
  assert.ok(html.includes('<link rel="canonical" href="https://models.jixoai.com/models/a/b/" />'));
  assert.ok(html.includes('<meta property="og:title" content="A &amp; B — models-json" />'));
  assert.ok(html.includes("/assets/index-abc.js"));
});

test("renderShell injects prerendered markup into the empty root mount", () => {
  const body = '<a class="skip-link" href="#main">Skip</a><main id="main">Prerendered</main>';
  const html = renderShell(TEMPLATE, {
    title: "T",
    description: "D",
    canonical: "https://models.jixoai.com/",
    body,
  });
  assert.ok(html.includes('<div id="root">' + body + "</div>"));
  assert.ok(!html.includes('<div id="root"></div>'));
  assert.doesNotThrow(() => assertPrerenderedRoot(html, "test"));
  assert.throws(() => assertPrerenderedRoot(TEMPLATE, "test"), /missing prerendered content/);
});

test("renderShell adds noindex only when asked", () => {
  const normal = renderShell(TEMPLATE, { title: "T", description: "D", canonical: "https://models.jixoai.com/" });
  assert.ok(!normal.includes('name="robots"'));
  const notFound = renderShell(TEMPLATE, {
    title: "T",
    description: "D",
    canonical: "https://models.jixoai.com/404.html",
    noindex: true,
  });
  assert.ok(notFound.includes('<meta name="robots" content="noindex" />'));
});

test("model shell paths use a reversible URL-safe escape and keep slashes inside ids", () => {
  assert.equal(modelShellPath("deepseek", "deepseek-flash"), "models/deepseek/deepseek-flash/index.html");
  assert.equal(
    modelShellPath("abacus", "MiniMaxAI/MiniMax-M3"),
    "models/abacus/MiniMaxAI/MiniMax-M3/index.html",
  );
  assert.equal(
    modelShellPath("amazon-bedrock", "amazon.nova-2-lite-v1:0"),
    "models/amazon-bedrock/amazon.nova-2-lite-v1~3A0/index.html",
  );
  assert.equal(
    modelShellPath("cloudflare-workers-ai", "@cf/x+y"),
    "models/cloudflare-workers-ai/~40cf/x~2By/index.html",
  );
  for (const path of [
    modelShellPath("amazon-bedrock", "amazon.nova-2-lite-v1:0"),
    modelShellPath("cloudflare-workers-ai", "@cf/x+y"),
  ]) {
    assert.ok(!path.includes("%"));
    assert.ok(!path.includes(":"));
    assert.ok(!path.includes("@"));
    assert.ok(!path.includes("+"));
  }
});

test("unsafe model segments are refused instead of being slugified", () => {
  for (const segment of ["", ".", "..", "a b", "a?b", "a#b", "a\\b"]) {
    assert.throws(() => assertSafeModelSegment(segment), /unsafe model path segment/);
  }
  assert.throws(() => modelShellPath("ok", "ok/../nope"), /unsafe model path segment/);
  assert.throws(() => modelShellPath("acme corp", "ok"), /unsafe model path segment/);
});

test("the name index is a compact tuple list with creator vendor fields", () => {
  const index = buildSearchNames({
    models: [
      { provider: "p", id: "a", displayName: "A", kind: "llm" },
      { provider: "p", id: "b/c", displayName: "B", kind: "llm", vendor: "v", iconName: "i" },
    ],
  });
  assert.equal(index.schemaVersion, 1);
  assert.equal(index.count, 2);
  assert.deepEqual(index.models[0], ["p", "a", "A", "llm", null, null]);
  assert.deepEqual(index.models[1], ["p", "b/c", "B", "llm", "v", "i"]);
});

test("asset references are absolute and inline scripts are rejected", () => {
  const refs = parseAssetReferences(TEMPLATE);
  assert.deepEqual(refs.sort(), ["/assets/index-abc.css", "/assets/index-abc.js"]);
  assert.throws(() => assertNoInlineScript("<script>alert(1)</script>", "test"), /inline script/);
  assert.doesNotThrow(() => assertNoInlineScript('<script type="module" src="/assets/app.js"></script>', "test"));
});

test("GitHub Pages hosting files are written from site/CNAME", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "site-v2-hosting-"));
  try {
    const result = await writeHostingFiles(dir);
    assert.equal(result.cname, "models.jixoai.com");
    assert.equal((await readFile(path.join(dir, "CNAME"), "utf8")).trim(), "models.jixoai.com");
    assert.equal(await readFile(path.join(dir, ".nojekyll"), "utf8"), "");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("top-level shells emit reciprocal locale alternates and detail shells only x-default", () => {
  const alternates = localizedAlternates("https://models.jixoai.com/models/");
  for (const code of ["en", "zh-CN", "zh-TW", "ja", "ko", "fr", "de", "ru", "es", "ar", "pt-BR", "it", "x-default"]) {
    assert.ok(alternates.some((entry) => entry.hreflang === code), "alternate " + code);
  }
  assert.equal(
    alternates.find((entry) => entry.hreflang === "ar")?.href,
    "https://models.jixoai.com/models/?lang=ar",
  );
  assert.equal(
    alternates.find((entry) => entry.hreflang === "en")?.href,
    "https://models.jixoai.com/models/",
  );
  const top = renderShell(TEMPLATE, {
    title: "Models",
    description: "D",
    canonical: "https://models.jixoai.com/models/",
    alternates: true,
    xDefault: "https://models.jixoai.com/models/",
  });
  assert.equal((top.match(/rel="alternate"/g) || []).length, 13);
  assert.ok(top.includes('hreflang="ar" href="https://models.jixoai.com/models/?lang=ar"'));
  assert.ok(top.includes('hreflang="x-default" href="https://models.jixoai.com/models/"'));

  const detail = renderShell(TEMPLATE, {
    title: "Model",
    description: "D",
    canonical: "https://models.jixoai.com/models/deepseek/deepseek-flash/",
    xDefault: "https://models.jixoai.com/models/deepseek/deepseek-flash/",
  });
  assert.equal((detail.match(/rel="alternate"/g) || []).length, 1);
  assert.ok(detail.includes('hreflang="x-default"'));
  assert.ok(!detail.includes('hreflang="ar"'));
});

test("sitemap lists canonical routes with locale alternates and model URLs", () => {
  const xml = buildSitemapXml(["https://models.jixoai.com/models/deepseek/deepseek-flash/"]);
  assert.ok(xml.includes("<loc>https://models.jixoai.com/models/</loc>"));
  assert.ok(xml.includes('xhtml:link rel="alternate" hreflang="ja" href="https://models.jixoai.com/?lang=ja"'));
  assert.ok(xml.includes('hreflang="x-default"'));
  assert.ok(xml.includes("<loc>https://models.jixoai.com/models/deepseek/deepseek-flash/</loc>"));
});
