import { fileURLToPath } from "node:url";
import { join, resolve, relative, isAbsolute } from "node:path";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const PROJECTS = join(ROOT, "projects");
export const LENSES = join(ROOT, "skills", "lenses");
export const PUBLIC = join(ROOT, "app", "public");

/** Resolve `rel` under `base`, refusing anything that escapes it. */
export function within(base, rel) {
  const p = resolve(base, rel);
  const r = relative(base, p);
  if (r.startsWith("..") || isAbsolute(r)) throw Object.assign(new Error("path escapes base"), { status: 400 });
  return p;
}
