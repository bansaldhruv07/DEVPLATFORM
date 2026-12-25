import { z } from 'zod';
import { isIndexable } from '../rag/files';
import { annotate, DiffFile } from './diff';

export const SEVERITIES = ['critical', 'major', 'minor', 'nit'] as const;
export type Severity = (typeof SEVERITIES)[number];
export type Verdict = 'approve' | 'comment' | 'request_changes';

export const reviewSchema = z.object({
  summary: z.string(),
  findings: z.array(
    z.object({
      file: z.string(),
      line: z.number().int(),
      severity: z.enum(SEVERITIES),
      category: z.enum(['bug', 'security', 'performance', 'reliability', 'maintainability']),
      title: z.string(),
      explanation: z.string(),
      suggestion: z.string(),
    })
  ),
});

export type RawReview = z.infer<typeof reviewSchema>;
export type Finding = RawReview['findings'][number];

const MAX_FILES = 25;
const MAX_PROMPT_CHARS = 90_000;
/** How far a line number may be off and still be moved to the nearest real line. */
const SNAP_DISTANCE = 3;

/** Choose the files that fit in one review, skipping lock files and generated code. */
export const selectFiles = (files: DiffFile[]) => {
  const included: DiffFile[] = [];
  const skipped: string[] = [];
  let size = 0;

  for (const file of files) {
    const length = annotate(file).length;
    const reviewable = isIndexable(file.path) && file.additions + file.deletions > 0;

    if (reviewable && included.length < MAX_FILES && size + length <= MAX_PROMPT_CHARS) {
      included.push(file);
      size += length;
    } else {
      skipped.push(file.path);
    }
  }

  return { included, skipped };
};

export const reviewPrompt = (title: string, files: DiffFile[]) =>
  `Review this change titled ${JSON.stringify(title)}.\n\n${files.map(annotate).join('\n\n')}`;

/**
 * Check every finding against the real diff. A model can cite a file or line that
 * does not exist; those findings are discarded instead of being shown as fact.
 */
export const groundFindings = (findings: Finding[], files: DiffFile[]) => {
  const lineNumbers = new Map(
    files.map((file) => [
      file.path,
      file.lines.flatMap((line) => (line.newLine === null ? [] : [line.newLine])),
    ])
  );

  const grounded: Finding[] = [];
  let discarded = 0;

  for (const finding of findings) {
    const candidates = lineNumbers.get(finding.file);
    const nearest = candidates?.reduce<number | null>(
      (best, line) =>
        best === null || Math.abs(line - finding.line) < Math.abs(best - finding.line) ? line : best,
      null
    );

    if (nearest == null || Math.abs(nearest - finding.line) > SNAP_DISTANCE) {
      discarded++;
      continue;
    }

    grounded.push({ ...finding, line: nearest });
  }

  grounded.sort(
    (a, b) =>
      SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
      a.file.localeCompare(b.file) ||
      a.line - b.line
  );

  return { findings: grounded, discarded };
};

/** The verdict follows from the findings by rule, so it is consistent between runs. */
export const verdictFor = (findings: Finding[]): Verdict => {
  if (findings.some((f) => f.severity === 'critical' || f.severity === 'major')) {
    return 'request_changes';
  }
  return findings.length ? 'comment' : 'approve';
};
