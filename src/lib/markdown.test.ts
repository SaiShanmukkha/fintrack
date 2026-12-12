import { describe, expect, it } from 'vitest';
import {
  markdownPlainPreview,
  parseMarkdown,
  parseMarkdownInlines,
  sanitizeMarkdownUrl,
} from './markdown';

describe('markdown parser', () => {
  it('parses headings, formatting, lists, task checklists, quotes, code blocks, and tables', () => {
    const md = [
      '# Invoice Notes',
      '',
      'Paid **in full** with *card* and ~~no fees~~ using `REF-42`.',
      '',
      '- [x] Verified receipt',
      '- [ ] Submit for reimbursement',
      '',
      '> Kept original PDF for taxes.',
      '',
      '| Item | Qty | Total |',
      '| :--- | :---: | ---: |',
      '| Coffee | 2 | $9.50 |',
      '',
      '```json',
      '{"ok": true}',
      '```',
      '',
      '---',
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks.map((block) => block.type)).toEqual([
      'heading',
      'paragraph',
      'list',
      'blockquote',
      'table',
      'code',
      'hr',
    ]);
    expect(blocks[2]).toMatchObject({
      type: 'list',
      ordered: false,
      items: [{ checked: true }, { checked: false }],
    });
    expect(blocks[4]).toMatchObject({
      type: 'table',
      alignments: ['left', 'center', 'right'],
    });
    expect(blocks[5]).toEqual({
      type: 'code',
      language: 'json',
      code: '{"ok": true}',
    });
  });

  it('sanitizes unsafe link protocols while preserving https and mailto links', () => {
    expect(sanitizeMarkdownUrl('https://example.com/receipt')).toBe('https://example.com/receipt');
    expect(sanitizeMarkdownUrl('mailto:billing@example.com')).toBe('mailto:billing@example.com');
    expect(sanitizeMarkdownUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeMarkdownUrl('data:text/html,<script>alert(1)</script>')).toBeNull();

    const unsafe = parseMarkdownInlines('[click](javascript:alert(1))');
    expect(unsafe).toEqual([{ type: 'text', text: '[click](javascript:alert(1))' }]);
  });

  it('creates clean plain-text previews for ledger rows', () => {
    const preview = markdownPlainPreview(
      '## Trip\n- [x] **Hotel** paid via [portal](https://example.com)',
    );
    expect(preview).toBe('Trip Hotel paid via portal');
  });
});
