import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const appDirectory = join(process.cwd(), "src", "app");

function source(file: string): string {
  return readFileSync(join(appDirectory, file), "utf8");
}

describe("app error pages", () => {
  it("ships the three App Router boundaries", () => {
    for (const file of ["error.tsx", "global-error.tsx", "not-found.tsx"]) {
      expect(existsSync(join(appDirectory, file)), file).toBe(true);
    }
  });

  it("keeps the route error boundary a client component with a reset", () => {
    const contents = source("error.tsx");
    expect(contents).toContain('"use client"');
    expect(contents).toContain("reset");
  });

  it("never renders an error message or a stack", () => {
    for (const file of ["error.tsx", "global-error.tsx", "not-found.tsx"]) {
      const contents = source(file);
      expect(contents, file).not.toContain("error.message");
      expect(contents, file).not.toContain(".stack");
    }
  });

  it("gives the global boundary its own document and the design tokens", () => {
    const contents = source("global-error.tsx");
    expect(contents).toContain("<html");
    expect(contents).toContain("<body");
    expect(contents).toContain('import "./globals.css"');
  });
});
