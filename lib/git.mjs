// Small git helpers shared by the gates. Every command runs in the project root.
import { spawnSync } from 'node:child_process'

// In a CI container git refuses a workspace owned by another user. The fix is one line, but it must be set
// under the same HOME as the step that runs git: a step with its own HOME does not see it (qavant-tests #3).
const OWNERSHIP_HINT = ' → in a container job run, in this same step: git config --global --add safe.directory "$GITHUB_WORKSPACE" (a step that sets its own HOME reads another .gitconfig)'

/** git's stderr, with the fix appended when git refused the workspace */
export const explainGitError = (err) => (/dubious ownership/.test(err) ? err.trim() + OWNERSHIP_HINT : err)

export function git(root, ...args) {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return { ok: r.status === 0, out: r.stdout ?? '', err: explainGitError(r.stderr ?? '') }
}

/** Files changed between the merge base of `base` and `head`: [{ status, path, oldPath }] (renames detected). */
export function changedFiles(root, base, head = 'HEAD') {
  const r = git(root, 'diff', '--name-status', '-M', `${base}...${head}`)
  if (!r.ok) throw new Error(`git diff ${base}...${head} failed: ${r.err.trim()} (is the history fetched? use fetch-depth: 0)`)
  return r.out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [status, a, b] = line.split('\t')
      return status.startsWith('R') ? { status: 'R', path: b, oldPath: a } : { status: status[0], path: a, oldPath: a }
    })
}

/** Content of a file at a revision, or null when it does not exist there. */
export function fileAt(root, rev, path) {
  const r = git(root, 'show', `${rev}:${path}`)
  return r.ok ? r.out : null
}

/** The merge base the diff is measured from (what `base...head` means). */
export function mergeBase(root, base, head = 'HEAD') {
  const r = git(root, 'merge-base', base, head)
  if (!r.ok) throw new Error(`no merge base between ${base} and ${head}: ${r.err.trim()}`)
  return r.out.trim()
}

export const TEST_FILE = /\.(spec|test)\.[cm]?[jt]sx?$/
export const under = (file, dirs) => dirs.some((d) => file === d || file.startsWith(d.replace(/\/$/, '') + '/'))
