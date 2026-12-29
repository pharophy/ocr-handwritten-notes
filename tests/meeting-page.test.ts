import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFile } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { promisify } from 'util';

vi.mock('../src/ocr', async (importOriginal) => ({
  ...(await importOriginal() as any),
  processHandwrittenImage: vi.fn().mockResolvedValue({ text: '- note line\n- AI: Sam to send doc', modelUsed: 'm', segmentTexts: [] }),
}));
vi.mock('../src/ocrValidator', () => ({
  validateOCROutput: vi.fn(),
  getValidationConfig: vi.fn().mockResolvedValue({ enabled: true, skipSummarizationThreshold: 0.5, appendReportOnIssues: true }),
  formatValidationReport: vi.fn().mockReturnValue('REPORT BODY'),
  getCorrectionConfig: vi.fn(),
  correctOCRIssues: vi.fn(),
}));
vi.mock('../src/summarize', async (importOriginal) => ({
  ...(await importOriginal() as any),
  summarizeText: vi.fn(),
}));

const { processImageFile } = await import('../src/pipeline');
const { summarizeText, SUMMARY_ERROR } = await import('../src/summarize');
const { validateOCROutput } = await import('../src/ocrValidator');
const { normalizeSummarySections, isMergedMeetingPage, parseMeetingDate } = await import('../src/meetingPage');

const SUMMARY = 'Summary:\nText.\n\nAction Items:\n- AI: Sam to send doc\n\nKey Learnings:\n- L\n\nKey Decisions:\n- D\n\nTags:\n#T';
let dir: string;
let image: string;

beforeEach(async () => {
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'meeting-page-'));
  image = path.join(dir, 'Sam 01-02.jpg');
  await fs.writeFile(image, 'x');
  vi.stubEnv('MERGE_SUMMARY_INTO_NOTES', 'true');
  (summarizeText as any).mockResolvedValue(SUMMARY);
  (validateOCROutput as any).mockResolvedValue({ hasIssues: true, overallConfidence: 0.72, issueCount: { critical: 1 }, recommendation: 'review' });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await fs.rm(dir, { recursive: true, force: true });
});

const run = () => processImageFile(image, { validation: 'on', correction: false, summarize: true });
const page = () => fs.readFile(path.join(dir, 'Sam 01-02.md'), 'utf8');

describe('merged meeting page', () => {
  it('writes one file ordered summary, notes, image', async () => {
    const result = await run();
    expect((await fs.readdir(dir)).sort()).toEqual(['Sam 01-02.jpg', 'Sam 01-02.md']);
    expect(await page()).toBe(
      '---\nocr-quality: 72\nocr-critical-issues: 1\n---\n' +
      '## Summary\nText.\n\n## Action Items\n- AI: Sam to send doc\n\n## Key Learnings\n- L\n\n## Key Decisions\n- D\n\n## Tags\n#T' +
      '\n\n---\n\n## Notes\n- note line\n- AI: Sam to send doc' +
      '\n\n---\n\n## Handwritten Notes\n![[Sam 01-02.jpg]]\n');
    expect(result?.summaryPath).toBe(result?.ocrPath);
    expect(console.log).toHaveBeenCalledWith('REPORT BODY');
  });

  it.each([[SUMMARY_ERROR], ['no summary']])('omits the summary section for %s', async (text) => {
    (summarizeText as any).mockResolvedValue(text);
    const result = await run();
    expect(result?.summaryPath).toBeUndefined();
    expect(await page()).not.toContain('## Summary');
    expect(await page()).toContain('![[Sam 01-02.jpg]]');
  });

  it('keeps notes and image but skips the summary when quality is too low', async () => {
    (validateOCROutput as any).mockResolvedValue({ hasIssues: false, overallConfidence: 0.2, issueCount: { critical: 0 }, recommendation: 'manual-transcribe' });
    await run();
    expect(summarizeText).not.toHaveBeenCalled();
    expect(await page()).toContain('## Notes\n- note line');
  });

  it.each([[undefined], ['false']])('keeps separate files when the flag is %s', async (flag) => {
    vi.stubEnv('MERGE_SUMMARY_INTO_NOTES', flag as any);
    await run();
    expect(await fs.readdir(dir)).toContain('Sam 01-02 - Summary and Actions.md');
  });
});

describe('summary headings', () => {
  it.each([
    ['### Summary\nText'], ['**Summary:**\nText'], ['**Summary**\nText'], ['Summary: Text'], ['- Summary: Text'], ['Text'],
  ])('normalizes %j', (input) => expect(normalizeSummarySections(input)).toBe('## Summary\nText'));

  it('leaves prose and repeated labels alone', () => {
    const text = '## Summary\nSummary of the plan\n\n## Key Learnings\n- Summary: keep it short';
    expect(normalizeSummarySections(text)).toBe(text);
  });

  it('does not treat an ordinary note as a merged page', () => {
    expect(isMergedMeetingPage('## Notes\n- x\n')).toBe(false);
  });
});

describe('aggregation reads both formats', () => {
  it.each([['aggregate-actions.ts'], ['aggregate-insights.ts']])('%s', async (script) => {
    await run();
    await fs.writeFile(path.join(dir, 'Old 01-01 - Summary and Actions.md'), 'Summary:\nS\n\nAction Items:\n- AI: Kim to review\n');
    const output = path.join(dir, 'out.txt');
    await promisify(execFile)(process.execPath, ['./node_modules/tsx/dist/cli.mjs', `src/${script}`, '--output', output],
      { env: { ...process.env, MONITORED_FOLDERS: dir } });
    const text = await fs.readFile(output, 'utf8');
    expect(text.match(/Sam to send doc/g)).toHaveLength(1);
    expect(text).toContain('Kim to review');
    expect(text).toMatch(/From Sam 01-02$/m);
  }, 20000);
});

describe('meeting date from the note name', () => {
  const jan6 = new Date(2027, 0, 6);
  it.each([
    ['2027-01-04 Sam', [2027, 0, 4]],
    ['2025-11-03 Sam', [2025, 10, 3]],
    ['Sam 12-30', [2026, 11, 30]],
    ['Sam 01-04', [2027, 0, 4]],
    ['Sam 01-15', [2027, 0, 15]],
    ['Sam 3-17', [2026, 2, 17]],
    ['Role 30-60 04-02', [2026, 3, 2]],
  ])('%s', (name, [y, m, d]) => expect(parseMeetingDate(name, jan6)).toEqual(new Date(y, m, d)));

  it('falls back to today without a date', () => expect(parseMeetingDate('Key points', jan6)).toEqual(jan6));
});
