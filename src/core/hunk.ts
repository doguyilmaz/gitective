export interface Hunk {
  header: string;
  newStart: number;
  newCount: number;
  diff: string;
  offsets: number[];
}

const HUNK_RE = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

// Index only lines present in the new file. Keep one patch string and slice
// the requested line on demand, even for an entire file added in one hunk.
export function parseUnifiedDiff(diff: string): Hunk[] {
  const hunks: Hunk[] = [];
  let current: Hunk | undefined;
  for (let start = 0; start < diff.length;) {
    const end = diff.indexOf("\n", start);
    const kind = diff[start];
    if (kind === "@") {
      const header = diff.slice(start, end === -1 ? undefined : end);
      const match = HUNK_RE.exec(header);
      if (match) {
        current = {
          header,
          newStart: Number(match[1]),
          newCount: match[2] === undefined ? 1 : Number(match[2]),
          diff,
          offsets: [],
        };
        hunks.push(current);
      }
    } else if (
      current &&
      current.offsets.length < current.newCount &&
      (kind === " " || kind === "+")
    ) {
      current.offsets.push(start);
    }
    if (end === -1) break;
    start = end + 1;
  }
  return hunks;
}

export function hunkForLine(hunks: Hunk[], line: number): Hunk | undefined {
  return hunks.find((h) => line >= h.newStart && line < h.newStart + h.newCount);
}

export function lineAtInHunk(hunk: Hunk, line: number): string | undefined {
  const start = hunk.offsets[line - hunk.newStart];
  if (start === undefined) return undefined;
  const end = hunk.diff.indexOf("\n", start);
  return hunk.diff.slice(start, end === -1 ? undefined : end);
}
