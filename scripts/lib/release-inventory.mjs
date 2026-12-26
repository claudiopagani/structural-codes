const forbiddenPath =
  /(^|\/)(?:viewer|scripts|src|tests|fixtures|docs|raw-sources|evidence|review|tmp|\.audit-private|node_modules|\.github)(?:\/|$)|(^|\/)\.env(?:\.|$)|\.(?:log|pdf|tgz|tsbuildinfo|pyc)$/iu;

export function verifyInventory(record, label, manifest, requiredFiles) {
  if (record.name !== manifest.name || record.version !== manifest.version) {
    throw new Error(`release package: ${label}: package inatteso ${record.name}@${record.version}`);
  }
  const paths = record.files.map(({ path }) => path.replaceAll("\\", "/"));
  const pathSet = new Set(paths);
  const missing = requiredFiles.filter((path) => !pathSet.has(path));
  if (missing.length) throw new Error(`release package: ${label}: file richiesti assenti: ${missing.join(", ")}`);

  const forbidden = paths.filter((path) => forbiddenPath.test(path) || (
    manifest.name === "structural-codes"
      ? path.startsWith("dist/solvers/")
      : !path.startsWith("package-dist/") && !requiredFiles.includes(path)
  ));
  if (forbidden.length) throw new Error(`release package: ${label}: file vietati: ${forbidden.join(", ")}`);
  return paths;
}
