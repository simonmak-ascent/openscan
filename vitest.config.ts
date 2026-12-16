import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    exclude: ["**/node_modules/**", "**/targets/**", "**/.openscan/**", "**/dist/**"],
    // Adapter integration tests spawn real tools (semgrep can take several seconds to start).
    testTimeout: 30_000,
  },
})
