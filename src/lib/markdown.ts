export type MarkdownInline =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: MarkdownInline[] }
  | { type: 'em'; children: MarkdownInline[] }
  | { type: 'del'; children: MarkdownInline[] }
  | { type: 'code'; text: string }
  | { type: 'link'; href: string; children: MarkdownInline[] };

export type MarkdownListItem = {
  checked?: boolean;
  children: MarkdownInline[];
};

export type MarkdownTableAlignment = 'left' | 'center' | 'right';

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: MarkdownInline[] }
  | { type: 'paragraph'; children: MarkdownInline[] }
  | { type: 'code'; language: string; code: string }
  | { type: 'blockquote'; blocks: MarkdownBlock[] }
  | { type: 'list'; ordered: boolean; items: MarkdownListItem[] }
  | {
      type: 'table';
      headers: MarkdownInline[][];
      alignments: MarkdownTableAlignment[];
      rows: MarkdownInline[][][];
    }
  | { type: 'hr' };

const SAFE_LINK_PROTOCOL = /^(https?:\/\/|mailto:)/i;

export function sanitizeMarkdownUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || !SAFE_LINK_PROTOCOL.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== 'http:' &&
      parsed.protocol !== 'https:' &&
      parsed.protocol !== 'mailto:'
    ) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export function parseMarkdownInlines(text: string): MarkdownInline[] {
  const nodes: MarkdownInline[] = [];
  let index = 0;

  function pushText(chunk: string) {
    if (!chunk) return;
    const prev = nodes[nodes.length - 1];
    if (prev?.type === 'text') {
      prev.text += chunk;
    } else {
      nodes.push({ type: 'text', text: chunk });
    }
  }

  while (index < text.length) {
    // Escaped markdown punctuation
    if (
      text[index] === '\\' &&
      index + 1 < text.length &&
      /[\\`*_{}[\]()#+\-.!|~>]/.test(text[index + 1])
    ) {
      pushText(text[index + 1]);
      index += 2;
      continue;
    }

    // Inline code
    if (text[index] === '`') {
      const end = text.indexOf('`', index + 1);
      if (end > index + 1) {
        nodes.push({ type: 'code', text: text.slice(index + 1, end) });
        index = end + 1;
        continue;
      }
    }

    // Links: [label](url)
    if (text[index] === '[') {
      const closeBracket = text.indexOf(']', index + 1);
      if (closeBracket > index + 1 && text[closeBracket + 1] === '(') {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen > closeBracket + 2) {
          const label = text.slice(index + 1, closeBracket);
          const rawHref = text.slice(closeBracket + 2, closeParen);
          const safeHref = sanitizeMarkdownUrl(rawHref);
          if (safeHref) {
            nodes.push({
              type: 'link',
              href: safeHref,
              children: parseMarkdownInlines(label),
            });
            index = closeParen + 1;
            continue;
          }
        }
      }
    }

    // Strong: **text** or __text__
    if ((text.startsWith('**', index) || text.startsWith('__', index)) && text.length > index + 3) {
      const delimiter = text.slice(index, index + 2);
      const end = text.indexOf(delimiter, index + 2);
      if (end > index + 2) {
        nodes.push({
          type: 'strong',
          children: parseMarkdownInlines(text.slice(index + 2, end)),
        });
        index = end + 2;
        continue;
      }
    }

    // Strikethrough: ~~text~~
    if (text.startsWith('~~', index) && text.length > index + 3) {
      const end = text.indexOf('~~', index + 2);
      if (end > index + 2) {
        nodes.push({
          type: 'del',
          children: parseMarkdownInlines(text.slice(index + 2, end)),
        });
        index = end + 2;
        continue;
      }
    }

    // Italic: *text* or _text_
    if ((text[index] === '*' || text[index] === '_') && text[index + 1] !== ' ') {
      const delimiter = text[index];
      const end = text.indexOf(delimiter, index + 1);
      if (end > index + 1 && text[end - 1] !== ' ') {
        nodes.push({
          type: 'em',
          children: parseMarkdownInlines(text.slice(index + 1, end)),
        });
        index = end + 1;
        continue;
      }
    }

    pushText(text[index]);
    index += 1;
  }

  return nodes;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function parseTableDivider(line: string): MarkdownTableAlignment[] | null {
  if (!line.includes('|')) return null;
  const cells = splitTableRow(line);
  if (cells.length === 0) return null;
  const alignments: MarkdownTableAlignment[] = [];
  for (const cell of cells) {
    if (!/^:?-{3,}:?$/.test(cell)) return null;
    if (cell.startsWith(':') && cell.endsWith(':')) alignments.push('center');
    else if (cell.endsWith(':')) alignments.push('right');
    else alignments.push('left');
  }
  return alignments;
}

function isHorizontalRule(line: string): boolean {
  const trimmed = line.trim();
  return /^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed);
}

function matchHeading(line: string): { level: 1 | 2 | 3 | 4 | 5 | 6; text: string } | null {
  const trimmed = line.trim();
  let hashes = 0;
  while (hashes < 6 && hashes < trimmed.length && trimmed[hashes] === '#') {
    hashes += 1;
  }
  if (hashes === 0 || trimmed[hashes] !== ' ') return null;
  let text = trimmed.slice(hashes + 1).trim();
  while (text.endsWith('#')) {
    text = text.slice(0, -1).trimEnd();
  }
  if (!text) return null;
  return {
    level: hashes as 1 | 2 | 3 | 4 | 5 | 6,
    text,
  };
}

function matchUnorderedItem(line: string): { checked?: boolean; text: string } | null {
  const trimmed = line.trimStart();
  if (trimmed.length < 2) return null;
  const marker = trimmed[0];
  if ((marker !== '-' && marker !== '*' && marker !== '+') || trimmed[1] !== ' ') return null;
  const rest = trimmed.slice(2).trimStart();
  if (
    rest.length >= 4 &&
    rest[0] === '[' &&
    (rest[1] === ' ' || rest[1] === 'x' || rest[1] === 'X') &&
    rest[2] === ']' &&
    rest[3] === ' '
  ) {
    return { checked: rest[1].toLowerCase() === 'x', text: rest.slice(4) };
  }
  return { text: rest };
}

function matchOrderedItem(line: string): { text: string } | null {
  const trimmed = line.trimStart();
  let digits = 0;
  while (digits < trimmed.length && trimmed[digits] >= '0' && trimmed[digits] <= '9') {
    digits += 1;
  }
  if (digits === 0 || trimmed[digits] !== '.' || trimmed[digits + 1] !== ' ') return null;
  return { text: trimmed.slice(digits + 2).trimStart() };
}

function matchFenceStart(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('```')) return null;
  const lang = trimmed.slice(3).trim();
  if (lang && !/^[a-zA-Z0-9_+-]+$/.test(lang)) return null;
  return lang;
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index];
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('```')) return true;
  if (isHorizontalRule(line)) return true;
  if (matchHeading(line)) return true;
  if (trimmed.startsWith('>')) return true;
  if (matchUnorderedItem(line) || matchOrderedItem(line)) return true;
  if (index + 1 < lines.length && line.includes('|') && parseTableDivider(lines[index + 1])) {
    return true;
  }
  return false;
}

export function parseMarkdown(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }

    // Fenced code block
    const fenceLanguage = matchFenceStart(line);
    if (fenceLanguage !== null) {
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && lines[index].trim() !== '```') {
        codeLines.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push({ type: 'code', language: fenceLanguage, code: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (isHorizontalRule(line)) {
      blocks.push({ type: 'hr' });
      index += 1;
      continue;
    }

    // Heading
    const heading = matchHeading(line);
    if (heading) {
      blocks.push({
        type: 'heading',
        level: heading.level,
        children: parseMarkdownInlines(heading.text),
      });
      index += 1;
      continue;
    }

    // Blockquote
    if (line.trimStart().startsWith('>')) {
      const quoteLines: string[] = [];
      while (index < lines.length && lines[index].trimStart().startsWith('>')) {
        const afterChevron = lines[index].trimStart().slice(1);
        quoteLines.push(afterChevron.startsWith(' ') ? afterChevron.slice(1) : afterChevron);
        index += 1;
      }
      blocks.push({ type: 'blockquote', blocks: parseMarkdown(quoteLines.join('\n')) });
      continue;
    }

    // GFM Table
    if (index + 1 < lines.length && line.includes('|')) {
      const alignments = parseTableDivider(lines[index + 1]);
      if (alignments) {
        const headerCells = splitTableRow(line);
        const headers = alignments.map((_, col) => parseMarkdownInlines(headerCells[col] ?? ''));
        index += 2;
        const rows: MarkdownInline[][][] = [];
        while (index < lines.length && lines[index].trim() && lines[index].includes('|')) {
          const rowCells = splitTableRow(lines[index]);
          rows.push(alignments.map((_, col) => parseMarkdownInlines(rowCells[col] ?? '')));
          index += 1;
        }
        blocks.push({ type: 'table', headers, alignments, rows });
        continue;
      }
    }

    // Unordered / task list
    if (matchUnorderedItem(line)) {
      const items: MarkdownListItem[] = [];
      while (index < lines.length) {
        const item = matchUnorderedItem(lines[index]);
        if (!item) break;
        items.push({
          ...(item.checked !== undefined ? { checked: item.checked } : {}),
          children: parseMarkdownInlines(item.text),
        });
        index += 1;
      }
      blocks.push({ type: 'list', ordered: false, items });
      continue;
    }

    // Ordered list
    if (matchOrderedItem(line)) {
      const items: MarkdownListItem[] = [];
      while (index < lines.length) {
        const item = matchOrderedItem(lines[index]);
        if (!item) break;
        items.push({ children: parseMarkdownInlines(item.text) });
        index += 1;
      }
      blocks.push({ type: 'list', ordered: true, items });
      continue;
    }

    // Paragraph
    const paragraphLines: string[] = [];
    while (index < lines.length && !isBlockStart(lines, index)) {
      paragraphLines.push(lines[index].trim());
      index += 1;
    }
    if (paragraphLines.length) {
      blocks.push({
        type: 'paragraph',
        children: parseMarkdownInlines(paragraphLines.join(' ')),
      });
    } else {
      index += 1;
    }
  }

  return blocks;
}

function flattenInlines(nodes: MarkdownInline[]): string {
  return nodes
    .map((node) => {
      if (node.type === 'text' || node.type === 'code') return node.text;
      return flattenInlines(node.children);
    })
    .join('');
}

function flattenBlocks(blocks: MarkdownBlock[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    switch (block.type) {
      case 'heading':
      case 'paragraph':
        parts.push(flattenInlines(block.children));
        break;
      case 'code':
        parts.push('[code]');
        break;
      case 'blockquote':
        parts.push(flattenBlocks(block.blocks));
        break;
      case 'list':
        for (const item of block.items) parts.push(flattenInlines(item.children));
        break;
      case 'table':
        parts.push(block.headers.map(flattenInlines).join(' '));
        for (const row of block.rows) parts.push(row.map(flattenInlines).join(' '));
        break;
      case 'hr':
        break;
    }
  }
  return parts.join(' ');
}

export function markdownPlainPreview(source: string, maxLength = 140): string {
  const plain = flattenBlocks(parseMarkdown(source)).replaceAll(/\s+/g, ' ').trim();
  if (plain.length <= maxLength) return plain;
  return `${plain.slice(0, maxLength - 1).trimEnd()}…`;
}
