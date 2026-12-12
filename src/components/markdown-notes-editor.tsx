'use client';

import { useRef, useState } from 'react';
import { MarkdownContent } from './markdown-content';

type MarkdownNotesEditorProps = {
  id?: string;
  name?: string;
  value: string;
  onChange: (nextValue: string) => void;
  maxLength?: number;
  placeholder?: string;
  rows?: number;
};

type ToolbarAction = {
  label: string;
  title: string;
  apply: (
    text: string,
    start: number,
    end: number,
  ) => { value: string; cursorStart: number; cursorEnd: number };
};

function wrapSelection(prefix: string, suffix: string, fallback: string): ToolbarAction['apply'] {
  return (text, start, end) => {
    const selected = text.slice(start, end) || fallback;
    const next = `${text.slice(0, start)}${prefix}${selected}${suffix}${text.slice(end)}`;
    return {
      value: next,
      cursorStart: start + prefix.length,
      cursorEnd: start + prefix.length + selected.length,
    };
  };
}

function prefixLine(prefix: string, fallback: string): ToolbarAction['apply'] {
  return (text, start, end) => {
    const selected = text.slice(start, end) || fallback;
    const needsLeadingNewline = start > 0 && text[start - 1] !== '\n';
    const insertion = `${needsLeadingNewline ? '\n' : ''}${prefix}${selected}`;
    const next = `${text.slice(0, start)}${insertion}${text.slice(end)}`;
    const offset = start + (needsLeadingNewline ? 1 : 0) + prefix.length;
    return { value: next, cursorStart: offset, cursorEnd: offset + selected.length };
  };
}

const toolbarActions: ToolbarAction[] = [
  { label: 'H', title: 'Heading', apply: prefixLine('## ', 'Section heading') },
  { label: 'B', title: 'Bold', apply: wrapSelection('**', '**', 'bold text') },
  { label: 'I', title: 'Italic', apply: wrapSelection('*', '*', 'italic text') },
  { label: 'S', title: 'Strikethrough', apply: wrapSelection('~~', '~~', 'strikethrough') },
  { label: '</>', title: 'Inline code', apply: wrapSelection('`', '`', 'code') },
  {
    label: 'Block',
    title: 'Code block',
    apply: (text, start, end) => {
      const selected = text.slice(start, end) || 'key: value';
      const lead = start > 0 && text[start - 1] !== '\n' ? '\n' : '';
      const insertion = `${lead}\`\`\`\n${selected}\n\`\`\`\n`;
      const offset = start + lead.length + 4;
      return {
        value: `${text.slice(0, start)}${insertion}${text.slice(end)}`,
        cursorStart: offset,
        cursorEnd: offset + selected.length,
      };
    },
  },
  { label: 'Quote', title: 'Blockquote', apply: prefixLine('> ', 'Note or reference') },
  { label: 'List', title: 'Bullet list', apply: prefixLine('- ', 'List item') },
  { label: 'Tasks', title: 'Checklist', apply: prefixLine('- [ ] ', 'Follow-up task') },
  {
    label: 'Table',
    title: 'Insert table',
    apply: (text, start, end) => {
      const lead = start > 0 && text[start - 1] !== '\n' ? '\n' : '';
      const snippet = `${lead}| Item | Qty | Cost |\n| :--- | :---: | ---: |\n| Item 1 | 1 | $0.00 |\n`;
      return {
        value: `${text.slice(0, start)}${snippet}${text.slice(end)}`,
        cursorStart: start + snippet.length,
        cursorEnd: start + snippet.length,
      };
    },
  },
  {
    label: 'Link',
    title: 'Insert link',
    apply: (text, start, end) => {
      const selected = text.slice(start, end) || 'receipt link';
      const insertion = `[${selected}](https://)`;
      const urlStart = start + selected.length + 3;
      return {
        value: `${text.slice(0, start)}${insertion}${text.slice(end)}`,
        cursorStart: urlStart,
        cursorEnd: urlStart + 8,
      };
    },
  },
];

export function MarkdownNotesEditor({
  id = 'transaction-notes',
  name = 'notes',
  value,
  onChange,
  maxLength = 4000,
  placeholder = 'Add details, breakdown tables, checklists, or links using Markdown…',
  rows = 5,
}: MarkdownNotesEditorProps) {
  const [mode, setMode] = useState<'write' | 'preview'>('write');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  function applyToolbar(action: ToolbarAction) {
    const element = textareaRef.current;
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    const result = action.apply(value, start, end);
    const clipped = result.value.slice(0, maxLength);
    onChange(clipped);
    setMode('write');
    window.requestAnimationFrame(() => {
      if (!textareaRef.current) return;
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(
        Math.min(result.cursorStart, clipped.length),
        Math.min(result.cursorEnd, clipped.length),
      );
    });
  }

  return (
    <div className="md-editor">
      <div className="md-editor-bar">
        <div className="md-editor-tabs" role="tablist" aria-label="Notes mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'write'}
            className={`md-editor-tab ${mode === 'write' ? 'is-active' : ''}`}
            onClick={() => setMode('write')}
          >
            Write
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'preview'}
            className={`md-editor-tab ${mode === 'preview' ? 'is-active' : ''}`}
            onClick={() => setMode('preview')}
          >
            Preview
          </button>
        </div>
        {mode === 'write' && (
          <div className="md-editor-tools" role="toolbar" aria-label="Markdown formatting">
            {toolbarActions.map((action) => (
              <button
                key={action.title}
                type="button"
                className="md-tool-button"
                title={action.title}
                aria-label={action.title}
                onClick={() => applyToolbar(action)}
              >
                {action.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {mode === 'write' ? (
        <textarea
          ref={textareaRef}
          id={id}
          name={name}
          className="md-editor-textarea"
          rows={rows}
          maxLength={maxLength}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
        />
      ) : (
        <>
          <input type="hidden" name={name} value={value} />
          <div className="md-editor-preview" aria-label="Markdown preview">
            <MarkdownContent
              content={value}
              emptyText="Nothing to preview yet. Switch to Write to add Markdown notes."
            />
          </div>
        </>
      )}

      <div className="md-editor-footer">
        <span>
          Supports headings, bold/italic, lists, checklists, tables, quotes, code, and links.
        </span>
        <span>
          {value.length.toLocaleString()} / {maxLength.toLocaleString()}
        </span>
      </div>
    </div>
  );
}
