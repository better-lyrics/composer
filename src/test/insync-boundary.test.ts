import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SRC_ROOT, walkSourceFiles } from "@/test/source-files";

// -- Helpers ------------------------------------------------------------------

// Static (`from "x"`), side-effect (`import "x"` at a line start) and dynamic (`import("x")`) imports. The word
// "import" inside a string, as in a test title, is not one.
const IMPORT_SPECIFIER = /\bfrom\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']/gm;

function importSpecifiers(source: string): string[] {
  return [...source.matchAll(IMPORT_SPECIFIER)].map((match) => match[1] ?? match[2] ?? match[3]);
}

function bypassesPackageExports(specifier: string): boolean {
  return /node_modules|@braccato\/insync\/dist\/|(^|\/)packages\//.test(specifier);
}

// -- Tests --------------------------------------------------------------------

describe("insync boundary", () => {
  it("the app imports insync by package name only", () => {
    const offenders = [...walkSourceFiles(SRC_ROOT)].flatMap((file) =>
      importSpecifiers(readFileSync(file, "utf8"))
        .filter(bypassesPackageExports)
        .map((specifier) => `${file}: ${specifier}`),
    );
    expect(offenders).toEqual([]);
  });
});
