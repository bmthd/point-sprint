import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    name: "domain",
    include: ["src/**/*.test.ts"],
  },
});
