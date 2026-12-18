/** Target preflight: what a path target may contain before any tool runs. */
import fs from "node:fs"
import path from "node:path"

const WALK_LIMIT = 50_000

function insideAnyNodeModules(relative: string): boolean {
  return relative.split(path.sep).includes("node_modules")
}

/** The pnpm workspace root above a target (the nearest ancestor with pnpm-workspace.yaml). */
function workspaceStoreRoot(realRoot: string): string | undefined {
  let dir = realRoot
  for (;;) {
    if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
      return path.join(dir, "node_modules")
    }
    const parent = path.dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
}

/**
 * Bounded lstat walk over a path target: reject a hostile basename, any symlink that resolves
 * outside the target root (CWE-59), and a tree too large to preflight (fail closed, never a silent
 * partial pass). `node_modules` is still traversed for escaping links; the only escaping links
 * accepted are pnpm workspace store links that resolve inside the target's own ancestor workspace
 * `node_modules`. `.git` is skipped as VCS metadata, and a `.git` symlink is itself checked.
 */
export function preflightPathTarget(root: string, walkLimit: number = WALK_LIMIT): void {
  if (path.basename(root).startsWith("-")) {
    throw new Error(`hostile target name (leading dash): ${root}`)
  }
  const realRoot = fs.realpathSync(root)
  // A single regular file is a valid target (a lockfile, a saved BOM, a rules file); anything
  // that is neither a file nor a directory (socket, fifo, device) is still refused.
  const rootStat = fs.statSync(realRoot)
  if (rootStat.isFile()) return
  if (!rootStat.isDirectory()) {
    throw new Error(`target is neither a regular file nor a directory: ${realRoot}`)
  }
  const storeRoot = workspaceStoreRoot(realRoot)
  let seen = 0
  const visit = (dir: string, inNodeModules: boolean): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      // Dependency trees are large by design: inspect them for escaping links, but do not charge
      // their entries to the target-owned walk budget.
      if (!inNodeModules) {
        seen += 1
        if (seen > walkLimit) {
          throw new Error(`target tree too large to preflight (limit ${walkLimit} entries)`)
        }
      }
      const full = path.join(dir, entry.name)
      const nestedNodeModules = inNodeModules || entry.name === "node_modules"
      if (entry.isSymbolicLink()) {
        let resolved: string
        try {
          resolved = fs.realpathSync(full)
        } catch {
          continue
        }
        const escaped = resolved !== realRoot && !resolved.startsWith(`${realRoot}${path.sep}`)
        if (escaped) {
          const relative = path.relative(realRoot, full)
          const storeLink =
            insideAnyNodeModules(relative) &&
            storeRoot !== undefined &&
            (resolved === storeRoot || resolved.startsWith(`${storeRoot}${path.sep}`))
          if (!storeLink) throw new Error(`symlink escapes the target: ${full} → ${resolved}`)
        }
      } else if (entry.isDirectory()) {
        if (entry.name === ".git") continue
        visit(full, nestedNodeModules)
      }
    }
  }
  visit(realRoot, false)
}
