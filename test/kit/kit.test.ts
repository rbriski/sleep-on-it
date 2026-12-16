import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const kit = fileURLToPath(new URL("../../kit", import.meta.url));
const apps = fileURLToPath(new URL("../../apps", import.meta.url));

/** Every relative import in the TypeScript under a folder, as [file, imported path]. */
function imports(folder: string): [string, string][] {
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ts"))
    .map((name) => resolve(folder, name))
    .flatMap((file) =>
      [
        ...readFileSync(file, "utf8").matchAll(
          /(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g,
        ),
      ].map(([, path]): [string, string] => [file, resolve(dirname(file), path)]),
    );
}

test("the kit stands on its own: nothing in it imports from an app", () => {
  const files = readdirSync(kit, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ts"))
    .map((name) => resolve(kit, name));
  assert.ok(files.length > 5);
  const leaks: string[] = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const [, path] of text.matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) {
      const target = relative(kit, resolve(dirname(file), path));
      if (target.startsWith("..")) leaks.push(`${relative(kit, file)} imports ${path}`);
    }
  }
  assert.deepEqual(leaks, []);
});

test("the apps stand apart: none imports from another", () => {
  const found = imports(apps);
  assert.ok(found.length > 20);
  const appOf = (path: string) => relative(apps, path).split("/")[0];
  const leaks = found
    .filter(([, target]) => !relative(apps, target).startsWith("..") && appOf(target) !== "")
    .filter(([file, target]) => appOf(file) !== appOf(target))
    .map(([file, target]) => `${relative(apps, file)} imports ${relative(apps, target)}`);
  assert.deepEqual(leaks, []);
});
