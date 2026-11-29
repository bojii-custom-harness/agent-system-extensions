import assert from "node:assert/strict";
import test from "node:test";
import { parseExtensionCatalogArguments } from "../packages/cli/src/extension-catalog-arguments.js";

test("extension catalog accepts explicit latest syntax and retains the existing syntax", () => {
  assert.deepEqual(parseExtensionCatalogArguments([]), {
    catalogUrl: undefined,
    outputPath: undefined,
  });
  assert.deepEqual(parseExtensionCatalogArguments(["--output", "catalog.json"]), {
    catalogUrl: undefined,
    outputPath: "catalog.json",
  });
  assert.deepEqual(parseExtensionCatalogArguments([
    "latest",
    "--catalog", "https://catalog.example/catalog.json",
    "--output", "catalog.json",
  ]), {
    catalogUrl: "https://catalog.example/catalog.json",
    outputPath: "catalog.json",
  });
});

test("extension catalog rejects unknown selectors instead of treating them as latest", () => {
  assert.throws(() => parseExtensionCatalogArguments(["stable"]), /Unknown catalog selector: stable/);
  assert.throws(() => parseExtensionCatalogArguments(["latest", "latest"]), /Unknown catalog selector: latest/);
});
