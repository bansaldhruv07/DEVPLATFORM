export interface DiffLine {
  type: 'add' | 'del' | 'context' | 'hunk';
  text: string;
  oldLine: number | null;
  newLine: number | null;
}

export interface DiffFile {
  path: string;
  lines: DiffLine[];
  additions: number;
  deletions: number;
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * Read the hunks of one file's patch. The line counts in each hunk header say exactly
 * where it ends, so removed lines that look like "--- headers" are not misread.
 */
const readHunks = (lines: string[], start: number) => {
  const parsed: DiffLine[] = [];
  let i = start;

  while (i < lines.length) {
    const header = HUNK.exec(lines[i]);
    if (!header) break;

    let oldLine = Number(header[1]);
    let newLine = Number(header[3]);
    let oldLeft = Number(header[2] ?? 1);
    let newLeft = Number(header[4] ?? 1);
    parsed.push({ type: 'hunk', text: lines[i], oldLine: null, newLine: null });
    i++;

    while (i < lines.length && (oldLeft > 0 || newLeft > 0)) {
      const raw = lines[i];
      const mark = raw[0];
      const text = raw.slice(1);

      if (mark === '\\') {
        i++;
        continue;
      }

      if (mark === '+') {
        parsed.push({ type: 'add', text, oldLine: null, newLine: newLine++ });
        newLeft--;
      } else if (mark === '-') {
        parsed.push({ type: 'del', text, oldLine: oldLine++, newLine: null });
        oldLeft--;
      } else if (mark === ' ' || raw === '') {
        parsed.push({ type: 'context', text, oldLine: oldLine++, newLine: newLine++ });
        oldLeft--;
        newLeft--;
      } else {
        break;
      }
      i++;
    }

    while (lines[i]?.startsWith('\\')) i++;
  }

  return { parsed, next: i };
};

const toFile = (path: string, lines: DiffLine[]): DiffFile => ({
  path,
  lines,
  additions: lines.filter((line) => line.type === 'add').length,
  deletions: lines.filter((line) => line.type === 'del').length,
});

/** Parse the `patch` field GitHub returns for a single file. */
export const parsePatch = (path: string, patch: string): DiffFile =>
  toFile(path, readHunks(patch.split('\n'), 0).parsed);

const cleanPath = (header: string) =>
  header.slice(4).split('\t')[0].trim().replace(/^[ab]\//, '');

/** Parse a whole `git diff` (or unified diff) covering any number of files. */
export const parseUnifiedDiff = (diff: string): DiffFile[] => {
  const lines = diff.replace(/\r\n?/g, '\n').split('\n');
  const files: DiffFile[] = [];
  let i = 0;

  while (i < lines.length) {
    if (!(lines[i].startsWith('--- ') && lines[i + 1]?.startsWith('+++ '))) {
      i++;
      continue;
    }

    const before = cleanPath(lines[i]);
    const after = cleanPath(lines[i + 1]);
    const { parsed, next } = readHunks(lines, i + 2);
    if (parsed.length) files.push(toFile(after === '/dev/null' ? before : after, parsed));
    i = Math.max(next, i + 2);
  }

  return files;
};

/** Render a file's diff for the model, numbering every line of the new version. */
export const annotate = (file: DiffFile): string => {
  const body = file.lines
    .map((line) => {
      if (line.type === 'hunk') return line.text;
      const number = line.newLine === null ? '' : String(line.newLine);
      const mark = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';
      return `${number.padStart(6)} ${mark} ${line.text.replaceAll('</diff>', '<\\/diff>')}`;
    })
    .join('\n');

  return `<diff file="${file.path}">\n${body}\n</diff>`;
};
