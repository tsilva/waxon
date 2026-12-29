import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { runBuild } from "../scripts/build.mjs";

test("prebuilt functions retain the release ID without a runtime variable", () => {
  // Load the final config, including the Workflow and Sentry wrappers, under
  // the same Next.js builder detection used for the hosted artifact.
  execFileSync(process.execPath, ["-e", `
    const assert = require("node:assert/strict");
    const { PHASE_PRODUCTION_BUILD } = require("next/constants");
    const loadConfig = require("next/dist/server/config").default;
    loadConfig(PHASE_PRODUCTION_BUILD, process.cwd(), { silent: true }).then(config => {
      delete process.env.NEXT_DEPLOYMENT_ID;
      assert.equal(config.experimental.runtimeServerDeploymentId, false);
      assert.equal(config.deploymentId, "gha-123-1");
      assert.equal(config.assetPrefix, "https://assets-waxon.tsilva.eu/site-assets/next");
    });
  `], {
    cwd: new URL("../", import.meta.url),
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      NOW_BUILDER: "1",
      VERCEL: "1",
      NEXT_R2: "true",
      VERCEL_DEPLOYMENT_ID: "gha-123-1",
      NEXT_DEPLOYMENT_ID: "gha-123-1",
    },
    stdio: "pipe",
  });
});

type SpawnCall = {
  command: string;
  args: string[];
};

function recordingSpawn(statuses: number[] = []) {
  const calls: SpawnCall[] = [];
  return {
    calls,
    spawn(command: string, args: readonly string[]) {
      calls.push({ command, args: [...args] });
      return { status: statuses.shift() ?? 0 };
    },
  };
}

test("Vercel preview and production builds prepare the database before compiling", () => {
  for (const vercelEnvironment of ["preview", "production"]) {
    const runner = recordingSpawn();

    assert.equal(
      runBuild({
        environment: { VERCEL_ENV: vercelEnvironment },
        spawn: runner.spawn,
      }),
      0,
    );
    assert.deepEqual(runner.calls, [
      { command: "pnpm", args: ["db:migrate"] },
      { command: "next", args: ["build"] },
    ]);
  }
});

test("local builds do not mutate a database", () => {
  const runner = recordingSpawn();

  assert.equal(runBuild({ environment: {}, spawn: runner.spawn }), 0);
  assert.deepEqual(runner.calls, [{ command: "next", args: ["build"] }]);
});

test("GitHub prebuilt compilation never runs database preparation", () => {
  const runner = recordingSpawn();

  assert.equal(runBuild({
    environment: {
      GITHUB_ACTIONS: "true",
      VERCEL_ENV: "production",
      VERCEL_DEPLOYMENT_ID: "gha-123-1",
      WAXON_BACKFILL_SEMANTIC_TAGS: "1",
    },
    spawn: runner.spawn,
  }), 0);
  assert.deepEqual(runner.calls, [{ command: "next", args: ["build"] }]);
});

test("a requested production build prepares the enriched semantic Tag space", () => {
  const runner = recordingSpawn();

  assert.equal(
    runBuild({
      environment: {
        VERCEL_ENV: "production",
        WAXON_BACKFILL_SEMANTIC_TAGS: "1",
      },
      spawn: runner.spawn,
    }),
    0,
  );
  assert.deepEqual(runner.calls, [
    { command: "pnpm", args: ["db:migrate"] },
    { command: "pnpm", args: ["semantic-tags:backfill"] },
    { command: "next", args: ["build"] },
  ]);
});

test("a failed semantic Tag backfill prevents activation of that space", () => {
  const runner = recordingSpawn([0, 1]);

  assert.equal(
    runBuild({
      environment: {
        VERCEL_ENV: "production",
        WAXON_BACKFILL_SEMANTIC_TAGS: "1",
      },
      spawn: runner.spawn,
    }),
    1,
  );
  assert.deepEqual(runner.calls, [
    { command: "pnpm", args: ["db:migrate"] },
    { command: "pnpm", args: ["semantic-tags:backfill"] },
  ]);
});

test("a failed Vercel migration prevents an incompatible app build", () => {
  for (const vercelEnvironment of ["preview", "production"]) {
    const runner = recordingSpawn([1]);

    assert.equal(
      runBuild({
        environment: { VERCEL_ENV: vercelEnvironment },
        spawn: runner.spawn,
      }),
      1,
    );
    assert.deepEqual(runner.calls, [
      { command: "pnpm", args: ["db:migrate"] },
    ]);
  }
});
