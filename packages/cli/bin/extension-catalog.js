#!/usr/bin/env node
import { updateCatalog, DEFAULT_CATALOG_URL } from "../src/commands.js";
import { parseExtensionCatalogArguments } from "../src/extension-catalog-arguments.js";

const usage = `Usage: extension-catalog [latest] [--catalog <url>] [--output <file>]

Fetches and validates the current complete public catalog. The optional latest selector is explicit syntax for the current catalog and does not select or download an Extension version. With --output it atomically replaces that file; without --output it writes JSON to stdout.`;

try {
  const options = parseExtensionCatalogArguments(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(`${usage}\n`);
  } else {
    options.catalogUrl ??= DEFAULT_CATALOG_URL;
    const result = await updateCatalog(options);
    if (result.outputPath) process.stdout.write(`Updated catalog at ${result.outputPath} (${result.catalog.extensions.length} releases)\n`);
    else process.stdout.write(result.content);
  }
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n${usage}\n`);
  process.exitCode = 1;
}
