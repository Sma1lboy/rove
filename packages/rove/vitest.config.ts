import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { defineConfig } from "vitest/config"

const includeBehavior = process.env.ROVE_INCLUDE_BEHAVIOR === "1"
const includeSocket = process.env.ROVE_INCLUDE_SOCKET === "1"
const includeDaemonCoverage = process.env.ROVE_COVERAGE_DAEMON === "1"
const exclude: string[] = ["test/render/**"]
const asked = process.argv.slice(2).join(" ")
if (asked.includes("test/render/")) throw new Error("test/render/** runs under bun, not vitest: bun test <file>")
if (asked.includes("test/daemon/") && !includeSocket)
  throw new Error(
    "test/daemon/** needs the socket suite: bun run test:socket (or ROVE_INCLUDE_SOCKET=1 bun x vitest run <file>)",
  )
if (asked.includes("test/behavior/") && !includeBehavior)
  throw new Error("test/behavior/** needs: bun run test:behavior (or ROVE_INCLUDE_BEHAVIOR=1 bun x vitest run <file>)")
if (!includeBehavior) exclude.push("test/behavior/**")
if (!includeSocket) {
  exclude.push("test/daemon/**")
}
if (process.platform === "win32") {
  const listed = readFileSync(path.resolve(__dirname, "test/windows-known-failing.txt"), "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"))
  exclude.push(...listed)
}

export default defineConfig({
  resolve: {
    alias: {
      "@/": `${path.resolve(__dirname, "src")}/`,
      "@tui/": `${path.resolve(__dirname, "src/tui")}/`,
      "@engine/": `${path.resolve(__dirname, "src/engine")}/`,
      "@orchestrator/": `${path.resolve(__dirname, "src/orchestrator")}/`,
      "@types/": `${path.resolve(__dirname, "src/types")}/`,
      "@test/": `${path.resolve(__dirname, "test")}/`,
    },
  },
  test: {
    include: ["test/**/*.test.ts", "test/**/*.test.tsx"],
    exclude,
    environment: "node",
    setupFiles: ["test/setup-env.ts"],
    coverage: {
      provider: "v8",
      allowExternal: true,
      include: includeDaemonCoverage
        ? [path.resolve(__dirname, "../rove-daemon/src/**/*.ts")]
        : [
            "src/**/*.ts",
            path.join(
              path.dirname(createRequire(import.meta.url).resolve("@sma1lboy/rove-core/package.json")),
              "src/**/*.ts",
            ),
            path.join(
              path.dirname(createRequire(import.meta.url).resolve("@sma1lboy/rove-client/package.json")),
              "src/**/*.ts",
            ),
            path.join(
              path.dirname(createRequire(import.meta.url).resolve("@sma1lboy/rove-api/package.json")),
              "src/**/*.ts",
            ),
          ],
      reporter: ["text-summary", "json-summary", "lcov"],
      reportsDirectory: includeDaemonCoverage ? "./coverage-daemon" : "./coverage",
    },
  },
})
