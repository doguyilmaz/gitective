export const UNCOMMITTED_SHA = "0".repeat(40);

// sha256 repos use 64-hex object ids and a 64-zero uncommitted sentinel
export function isUncommittedSha(sha: string): boolean {
  return (sha.length === 40 || sha.length === 64) && /^0+$/.test(sha);
}

export interface BlameCommit {
  sha: string;
  author: string;
  authorEmail: string;
  authorTime: number;
  summary: string;
  previous?: { sha: string; path: string };
  boundary: boolean;
  filename: string;
  isUncommitted: boolean;
}

export interface BlameLine {
  line: number;
  sha: string;
  origLine: number;
}

interface BlameRange {
  start: number;
  count: number;
  origStart: number;
  commit: BlameCommit;
}

export type FileBlame = BlameRange[];

export interface LineBlame {
  line: BlameLine;
  commit: BlameCommit;
}

export function lineBlameAt(blame: FileBlame, line: number): LineBlame | undefined {
  let low = 0;
  let high = blame.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    const range = blame[mid]!;
    if (line < range.start) high = mid;
    else if (line >= range.start + range.count) low = mid + 1;
    else
      return {
        line: { line, sha: range.commit.sha, origLine: range.origStart + line - range.start },
        commit: range.commit,
      };
  }
  return undefined;
}

const ENTRY_RE = /^([0-9a-f]{40}(?:[0-9a-f]{24})?) (\d+) (\d+) (\d+)$/;

const SIMPLE_ESCAPES: Record<string, number> = {
  "\\": 0x5c,
  '"': 0x22,
  n: 0x0a,
  r: 0x0d,
  t: 0x09,
  a: 0x07,
  b: 0x08,
  f: 0x0c,
  v: 0x0b,
};

// git C-quotes special paths; octal escapes are raw UTF-8 BYTES, not code points
export function unquotePath(raw: string): string {
  if (!raw.startsWith('"') || !raw.endsWith('"')) return raw;
  const inner = raw.slice(1, -1);
  const encoder = new TextEncoder();
  const bytes: number[] = [];
  let i = 0;
  while (i < inner.length) {
    if (inner[i] === "\\" && i + 1 < inner.length) {
      const octal = inner.slice(i + 1, i + 4);
      if (/^[0-7]{3}$/.test(octal)) {
        bytes.push(parseInt(octal, 8));
        i += 4;
        continue;
      }
      const simple = SIMPLE_ESCAPES[inner[i + 1] as string];
      if (simple !== undefined) {
        bytes.push(simple);
        i += 2;
        continue;
      }
    }
    const char = String.fromCodePoint(inner.codePointAt(i)!);
    bytes.push(...encoder.encode(char));
    i += char.length;
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

function newCommit(sha: string): BlameCommit {
  return {
    sha,
    author: "",
    authorEmail: "",
    authorTime: 0,
    summary: "",
    boundary: false,
    filename: "",
    isUncommitted: isUncommittedSha(sha),
  };
}

// Incremental blame emits disjoint ranges in commit order, terminated by filename.
export function parseIncremental(output: string): FileBlame {
  const commits = new Map<string, BlameCommit>();
  const ranges: FileBlame = [];
  // Git repeats paths for every range. Decode escaped UTF-8 only once per path.
  const paths = new Map<string, string>();
  function decodePath(raw: string): string {
    if (!raw.startsWith('"')) return raw;
    const cached = paths.get(raw);
    if (cached !== undefined) return cached;
    const decoded = unquotePath(raw);
    paths.set(raw, decoded);
    return decoded;
  }

  let current: BlameRange | undefined;
  let previous: BlameCommit["previous"];

  for (let start = 0; start < output.length;) {
    const end = output.indexOf("\n", start);
    const raw = end === -1 ? output.slice(start) : output.slice(start, end);
    start = end === -1 ? output.length : end + 1;
    if (!current) {
      const entry = ENTRY_RE.exec(raw);
      if (!entry) continue;
      const sha = entry[1]!;
      const commit = commits.get(sha) ?? newCommit(sha);
      current = {
        commit,
        origStart: Number(entry[2]),
        start: Number(entry[3]),
        count: Number(entry[4]),
      };
      continue;
    }

    const commit = current.commit;
    const space = raw.indexOf(" ");
    const key = space === -1 ? raw : raw.slice(0, space);
    const value = space === -1 ? "" : raw.slice(space + 1);

    switch (key) {
      case "author":
        commit.author = value;
        break;
      case "author-mail":
        commit.authorEmail = value.replace(/^<|>$/g, "");
        break;
      case "author-time":
        commit.authorTime = Number(value);
        break;
      case "summary":
        commit.summary = value;
        break;
      case "boundary":
        commit.boundary = true;
        break;
      case "previous": {
        const shaEnd = value.indexOf(" ");
        if (shaEnd > 0) {
          previous = {
            sha: value.slice(0, shaEnd),
            path: decodePath(value.slice(shaEnd + 1)),
          };
        }
        break;
      }
      case "filename": {
        const filename = decodePath(value);
        if (!commits.has(commit.sha)) {
          commit.filename = filename;
          commit.previous = previous;
          commits.set(commit.sha, commit);
        } else if (
          commit.filename !== filename ||
          previous?.sha !== commit.previous?.sha ||
          previous?.path !== commit.previous?.path
        ) {
          current.commit = { ...commit, filename, previous };
        }
        previous = undefined;
        ranges.push(current);
        current = undefined;
        break;
      }
    }
  }

  return ranges.sort((a, b) => a.start - b.start);
}
