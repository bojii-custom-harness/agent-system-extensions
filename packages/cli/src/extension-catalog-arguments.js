export function parseExtensionCatalogArguments(args) {
  const values = new Map();
  const optionStart = args[0] === "latest" ? 1 : 0;
  if (args[optionStart] && !args[optionStart].startsWith("--")) {
    throw new Error(`Unknown catalog selector: ${args[optionStart]}`);
  }
  for (let index = optionStart; index < args.length; index += 1) {
    const name = args[index];
    if (name === "--help" || name === "-h") return { help: true };
    if (!["--catalog", "--output"].includes(name)) throw new Error(`Unknown option: ${name}`);
    const value = args[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`Missing value for ${name}`);
    if (values.has(name)) throw new Error(`Option may only be specified once: ${name}`);
    values.set(name, value);
    index += 1;
  }
  return {
    catalogUrl: values.get("--catalog"),
    outputPath: values.get("--output"),
  };
}
