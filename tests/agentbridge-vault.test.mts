import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error The domain helper is plain JavaScript.
import { validateRequest } from "../scripts/agentbridge-tools.mjs";

test("Vault request validation rejects arbitrary commands, models and oversized input", () => {
  assert.equal(validateRequest({ operation: "answer-question", prompt: "Synthetic" }).prompt, "Synthetic");
  assert.throws(() => validateRequest({ operation: "exec", command: "anything" }));
  assert.throws(() => validateRequest({ operation: "answer-question", prompt: "x", model: "other/model" }));
  assert.throws(() => validateRequest({ operation: "answer-question", prompt: "x".repeat(12001) }));
  assert.throws(() => validateRequest({ operation: "question-search-embeddings", prompts: [] }));
  assert.throws(() => validateRequest({ operation: "evaluate-recall", prompt: "x", answer: "y" }));
});
