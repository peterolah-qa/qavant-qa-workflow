// Masking for anything the workflow writes out of a failed run (W6): job summaries, artifacts, issues.
// Two layers: the VALUES of secret-looking environment variables, wherever they appear, and PATTERNS of
// credentials (cookies, bearer tokens, URL passwords, provider tokens, JWTs, long random strings).
// It masks too much rather than too little: a 40-character commit SHA is masked too.

const SECRET_NAME = /(TOKEN|SECRET|PASSW|PWD|KEY|COOKIE|SESSION|CREDENTIAL|AUTH|DATABASE_URL|CONNECTION|DSN|PRIVATE)/i
const NOT_SECRET = /^(PWD|OLDPWD|INIT_CWD|HOME|PATH|TMPDIR|RUNNER_TEMP|RUNNER_WORKSPACE|GITHUB_WORKSPACE)$/ // paths, not passwords
const COOKIE_ATTRIBUTE = /^(path|domain|expires|max-age|samesite)$/i // not secret, and useful for triage
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g // eslint-disable-line no-control-regex

/** env values worth masking: long enough to be a secret, not a word every log contains */
function secretValues(env) {
  return Object.entries(env)
    .filter(([name, value]) => SECRET_NAME.test(name) && !NOT_SECRET.test(name) && typeof value === 'string' && value.length >= 6 && !/^(true|false|null|undefined|\d{1,5})$/i.test(value))
    .sort((a, b) => b[1].length - a[1].length) // longest first: a value that contains another
}

const PATTERNS = [
  // HTTP headers, as raw text or as JSON
  [/\b(authorization|proxy-authorization)(["']?\s*[:=]\s*["']?)(bearer|basic|token)\s+[^\s"',;]+/gi, (_, h, sep, scheme) => `${h}${sep}${scheme} «masked»`],
  [/\b(set-cookie|cookie)(["']?\s*[:=]\s*["']?)([^"'\n]+)/gi, (_, h, sep, v) => `${h}${sep}${v.replace(/([^=;\s]+)=([^;]*)/g, (pair, name) => (COOKIE_ATTRIBUTE.test(name) ? pair : `${name}=«masked»`))}`],
  // name=value pairs whose name says what it is (cookies, query strings, form bodies, env dumps)
  [/\b([\w-]*(?:session|token|secret|passw(?:or)?d|api[_-]?key|access[_-]?key|auth|sid|csrf|jwt)[\w-]*)=(?!«)([^\s&;,"'`)]{6,})/gi, '$1=«masked»'],
  [/("[\w-]*(?:session|token|secret|password|apikey|api_key|authorization|cookie)[\w-]*"\s*:\s*")([^"]{6,})(")/gi, '$1«masked»$3'],
  // credentials inside URLs: postgres://user:pass@host
  [/\b([a-z][a-z0-9+.-]*:\/\/)([^\s/@:]+):([^\s/@]+)@/gi, '$1«masked»@'],
  // provider tokens and keys with a known shape
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/g, '«masked:github-token»'],
  [/\bgithub_pat_[A-Za-z0-9_]{50,}\b/g, '«masked:github-token»'],
  [/\bsk-ant-[A-Za-z0-9_-]{20,}/g, '«masked:anthropic-key»'],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, '«masked:aws-key»'],
  [/\bnfp_[A-Za-z0-9]{30,}\b/g, '«masked:netlify-token»'],
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g, '«masked:jwt»'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '«masked:private-key»'],
  // UUIDs: in many apps the session id IS a UUID (in Qavant Pay the sandbox id behind the cookie, see #83)
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '«masked:uuid»'],
  // anything long and random: hex or base64 of 32+ characters (session ids, hashes, keys)
  [/\b[0-9a-f]{32,}\b/gi, '«masked:hex»'],
  [/(?<![\w/.-])[A-Za-z0-9+/_-]{40,}={0,2}(?![\w/.-])/g, (m) => (/[0-9]/.test(m) && /[A-Za-z]/.test(m) ? '«masked:random»' : m)],
]

/**
 * @param {Record<string, string | undefined>} env usually process.env
 * @returns {(text: string) => string}
 */
export function masker(env = {}) {
  const values = secretValues(env)
  return (text) => {
    let out = String(text ?? '').replace(ANSI, '')
    for (const [name, value] of values) out = out.split(value).join(`«env:${name}»`)
    for (const [re, to] of PATTERNS) out = out.replace(re, to)
    return out
  }
}
