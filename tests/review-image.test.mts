import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("the public review illustration uses its content hash and native dimensions", async () => {
  const view = await readFile(new URL("../app/(app)/review/ReviewWelcome.tsx", import.meta.url), "utf8");
  const path = view.match(/src="(\/review\/first-question-cards\.([a-f0-9]{12})\.png)"/);
  assert.ok(path);
  const bytes = await readFile(new URL("../public" + path[1], import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex").slice(0, 12), path[2]);
  assert.ok(view.includes("width={" + bytes.readUInt32BE(16) + "}"));
  assert.ok(view.includes("height={" + bytes.readUInt32BE(20) + "}"));
});
