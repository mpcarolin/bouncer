// The Store build (`pnpm build` → dist/chrome) against what may ship: no mock provider, no
// benchmark page, and exactly the permissions it needs. No browser is needed. The e2e build
// must not carry the benchmark either.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { MOCK_MARKER } from "../src/ai/mock/provider.ts";

const STORE = join(import.meta.dirname, "..", "dist", "chrome");
const E2E = join(import.meta.dirname, "..", "dist", "chrome-e2e");

/** Every file under `dir`, relative to it. */
async function files(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).slice(dir.length + 1));
}

async function filesContaining(dir: string, needle: string): Promise<string[]> {
  const out: string[] = [];
  for (const f of await files(dir)) {
    if ((await readFile(join(dir, f))).includes(needle)) out.push(f);
  }
  return out;
}

test("no file in the Store build contains the mock provider", async () => {
  expect(await files(STORE)).toContain("background.js");
  expect(await filesContaining(STORE, MOCK_MARKER)).toEqual([]);
});

test("the e2e build does contain it, so the check above can't pass for want of a marker", async () => {
  expect((await filesContaining(E2E, MOCK_MARKER)).length).toBeGreaterThan(0);
});

test("neither the Store build nor the e2e build has the benchmark page, or any of its code", async () => {
  for (const dir of [STORE, E2E]) {
    const benchFiles = (await files(dir)).filter((f) => /bench/i.test(f));
    expect(benchFiles, dir).toEqual([]);
    expect(await filesContaining(dir, "runBenchmark"), dir).toEqual([]);
  }
});

test("the Store build's manifest asks for exactly storage, scripting, webNavigation and all URLs", async () => {
  const manifest = JSON.parse(await readFile(join(STORE, "manifest.json"), "utf8"));
  expect(manifest.manifest_version).toBe(3);
  expect(manifest.minimum_chrome_version).toBe("138");
  expect(manifest.permissions).toEqual(["storage", "scripting", "webNavigation"]);
  expect(manifest.host_permissions).toEqual(["<all_urls>"]);
  expect(manifest).not.toHaveProperty("optional_permissions");
  expect(manifest).not.toHaveProperty("optional_host_permissions");
});

test("every icon the Store build's manifest names is in the build", async () => {
  const manifest = JSON.parse(await readFile(join(STORE, "manifest.json"), "utf8"));
  const paths = [...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)];
  expect(Object.keys(manifest.icons)).toEqual(["16", "32", "48", "128"]);
  const built = await files(STORE);
  for (const p of paths) expect(built).toContain(p);
  expect(built).toContain("icon.svg");
});
