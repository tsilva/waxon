import { isAbsolute, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

const handoffSourceMaps = process.env.SENTRY_MAP_HANDOFF === "true";

async function injectServerDebugIds({ distDir }: { distDir: string }) {
  const cli = process.env.SENTRY_HANDOFF_CLI;
  if (!cli || !isAbsolute(cli)) {
    throw new Error("Missing the verified Sentry CLI for the source-map handoff.");
  }
  execFileSync(cli, ["sourcemaps", "inject", "."], {
    cwd: resolve(distDir, "server"),
    env: { HOME: process.env.RUNNER_TEMP, NODE_ENV: "production" },
    stdio: "inherit",
  });
}

const nextConfig: NextConfig = {
  ...(process.env.NEXT_R2 === "true"
    ? {
        assetPrefix: "https://assets-waxon.tsilva.eu/site-assets/next",
        // The prebuilt server starts without NEXT_DEPLOYMENT_ID at runtime.
        deploymentId: process.env.VERCEL_DEPLOYMENT_ID,
        experimental: { runtimeServerDeploymentId: false },
      }
    : {}),
  productionBrowserSourceMaps: handoffSourceMaps,
  ...(handoffSourceMaps ? { compiler: { runAfterProductionCompile: injectServerDebugIds } } : {}),
  ...(handoffSourceMaps ? { turbopack: { debugIds: true } } : {}),
  devIndicators: false,
  ...(process.env.WAXON_LOCAL_VAULT === "1"
    ? { logging: false as const, skipProxyUrlNormalize: true,
        typescript: { tsconfigPath: process.env.WAXON_VAULT_TSCONFIG || "tsconfig.json" } }
    : {}),
  distDir: process.env.NEXT_DEV_OUTPUT_DIR || ".next",
  htmlLimitedBots: /.*/,
  webpack(config) {
    config.module.rules.push({
      test: /\.mts$/u,
      use: [
        {
          loader: new URL("./scripts/lib/next-mts-loader.mjs", import.meta.url)
            .pathname,
        },
      ],
    });

    return config;
  },
  async rewrites() {
    return [{
      source: "/review/first-question-cards.png",
      destination: "/review/first-question-cards.b8655bf74fe0.png",
    }];
  },
  async headers() {
    return [
      {
        source: "/landing/:asset(practice-journal-hero-\\d+\\.[a-f0-9]{12}\\.avif)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/review/first-question-cards.b8655bf74fe0.png",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      {
        source: "/fonts/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
  outputFileTracingIncludes: {
    "/api/:path*": ["./prompts/**/*.md", "./reference/question-quality.md"],
  },
};

const isHostedBuild = process.env.VERCEL === "1" && Boolean(process.env.VERCEL_DEPLOYMENT_ID);

export default withSentryConfig(withWorkflow(nextConfig), {
  useRunAfterProductionCompileHook: isHostedBuild && !handoffSourceMaps ? undefined : false,
  authToken: isHostedBuild && !handoffSourceMaps ? process.env.SENTRY_AUTH_TOKEN : undefined,
  org: "tsilva",
  project: "waxon",
  silent: !process.env.CI,
  sourcemaps: {
    disable: handoffSourceMaps || !isHostedBuild || !process.env.SENTRY_AUTH_TOKEN,
  },
  widenClientFileUpload: !handoffSourceMaps && Boolean(process.env.SENTRY_AUTH_TOKEN),
  tunnelRoute: "/monitoring",

  webpack: {
    disableSentryConfig: !isHostedBuild,
    treeshake: {
      removeDebugLogging: true,
    },
  },
});
