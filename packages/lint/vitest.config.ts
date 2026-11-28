import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    name: "lint",
    include: ["src/**/*.test.ts"],
  },
});
