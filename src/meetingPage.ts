import fs from 'fs/promises';
import path from 'path';

/**
 * Single-page meeting output, enabled with MERGE_SUMMARY_INTO_NOTES=true:
 *
 *   ## Summary / ## Action Items / ## Key Learnings / ## Key Decisions / ## Tags
 *   ---
 *   ## Notes              (final transcription)
 *   ---
 *   ## Handwritten Notes  (embedded source image)
 *
 * The OCR quality score goes in frontmatter, so it stays out of the readable page.
 */

export const SECTION_LABELS = ['Summary', 'Action Items', 'Key Learnings', 'Key Decisions', 'Tags'];

/** Read at call time: dotenv loads after module imports are evaluated. */
export function mergeSummaryIntoNotes(): boolean {
  return (process.env.MERGE_SUMMARY_INTO_NOTES ?? '').trim().toLowerCase() === 'true';
}

const SUMMARY_LABEL_LINE = new RegExp(
  `^(?:[-*]\\s+)?(?:#{1,6}\\s*)?(?:\\*\\*)?(${SECTION_LABELS.join('|')})(?:\\*\\*\\s*:?|:\\*\\*|:|\\s*$)\\s*(.*)$`,
  'i'
);

/**
 * Models label sections as "Summary:", "### Summary", "**Summary:**" or "- Summary: …".
 * Rewrite the first occurrence of each label as an H2, keeping any inline text below it.
 */
export function normalizeSummarySections(summary: string): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of summary.trim().split('\n')) {
    const match = line.match(SUMMARY_LABEL_LINE);
    const label = match && SECTION_LABELS.find(l => l.toLowerCase() === match[1].toLowerCase());
    if (!match || !label || seen.has(label)) {
      out.push(line);
      continue;
    }
    seen.add(label);
    while (out.length > 0 && out[out.length - 1].trim() === '') out.pop();
    if (out.length > 0) out.push('');
    out.push(`## ${label}`);
    if (match[2].trim()) out.push(match[2].trim());
  }
  const text = out.join('\n').trim();
  return seen.has('Summary') ? text : `## Summary\n${text}`;
}

export interface MeetingPageInput {
  imageName: string;
  transcription: string;
  summary?: string;
  /** Whole-number percent. */
  quality?: number;
  criticalIssues?: number;
}

export function buildMeetingPage({ imageName, transcription, summary, quality, criticalIssues }: MeetingPageInput): string {
  const frontmatter = quality === undefined
    ? ''
    : `---\nocr-quality: ${quality}\nocr-critical-issues: ${criticalIssues ?? 0}\n---\n`;
  const parts = [
    ...(summary ? [normalizeSummarySections(summary)] : []),
    `## Notes\n${transcription.trim()}`,
    `## Handwritten Notes\n![[${imageName}]]`,
  ];
  return `${frontmatter}${parts.join('\n\n---\n\n')}\n`;
}

const LEGACY_SUMMARY_FILE = /Summary and Actions\.md$/i;

/** A merged page has a "## Summary" heading followed later by a "## Notes" heading. */
export function isMergedMeetingPage(content: string): boolean {
  return /^## Summary\s*$[\s\S]*^## Notes\s*$/m.test(content);
}

/** Every file carrying a meeting summary: separate summary files and merged pages. */
export async function findSummaryFiles(dir: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await findSummaryFiles(fullPath).catch((error: any) => {
        console.warn(`⚠️  Could not scan ${fullPath}: ${error.message}`);
        return [];
      }));
    } else if (LEGACY_SUMMARY_FILE.test(entry.name)) {
      files.push(fullPath);
    } else if (entry.name.toLowerCase().endsWith('.md')) {
      const content = await fs.readFile(fullPath, 'utf-8').catch(() => '');
      if (isMergedMeetingPage(content)) files.push(fullPath);
    }
  }
  return files;
}

export function meetingNameFrom(filePath: string): string {
  return path.basename(filePath)
    .replace(/\s*-?\s*Summary and Actions\.md$/i, '')
    .replace(/\.md$/i, '');
}

/** Notes may be titled for a meeting up to this many days ahead. */
const MAX_DAYS_AHEAD = 14;

/**
 * Meeting date from a note name. A full date ("2027-01-04 Sam") is used as written.
 * "Sam 12-30" has no year, so take the latest one that is not more than MAX_DAYS_AHEAD
 * away: a December note read in January belongs to the previous year. Falls back to today.
 */
export function parseMeetingDate(name: string, today: Date = new Date()): Date {
  const build = (year: number, month: number, day: number): Date | null => {
    const date = new Date(year, month - 1, day);
    return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
  };
  const full = name.match(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/);
  const fullDate = full && build(+full[1], +full[2], +full[3]);
  if (fullDate) return fullDate;

  const latest = new Date(today.getFullYear(), today.getMonth(), today.getDate() + MAX_DAYS_AHEAD);
  for (const [, month, day] of name.matchAll(/(?<!\d)(\d{1,2})-(\d{1,2})(?!\d)/g)) {
    for (const year of [today.getFullYear() + 1, today.getFullYear(), today.getFullYear() - 1]) {
      const date = build(year, +month, +day);
      if (date && date <= latest) return date;
    }
  }
  return today;
}
