'use client';

import { Fragment, type ReactNode } from 'react';
import { parseMarkdown, type MarkdownBlock, type MarkdownInline } from '@/lib/markdown';

function renderInlines(nodes: MarkdownInline[], keyPrefix: string): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.type) {
      case 'text':
        return <Fragment key={key}>{node.text}</Fragment>;
      case 'strong':
        return <strong key={key}>{renderInlines(node.children, key)}</strong>;
      case 'em':
        return <em key={key}>{renderInlines(node.children, key)}</em>;
      case 'del':
        return <del key={key}>{renderInlines(node.children, key)}</del>;
      case 'code':
        return <code key={key}>{node.text}</code>;
      case 'link':
        return (
          <a key={key} href={node.href} target="_blank" rel="noopener noreferrer">
            {renderInlines(node.children, key)}
          </a>
        );
    }
  });
}

function renderHeading(
  level: 1 | 2 | 3 | 4 | 5 | 6,
  children: MarkdownInline[],
  key: string,
): ReactNode {
  const content = renderInlines(children, key);
  switch (level) {
    case 1:
      return <h1 key={key}>{content}</h1>;
    case 2:
      return <h2 key={key}>{content}</h2>;
    case 3:
      return <h3 key={key}>{content}</h3>;
    case 4:
      return <h4 key={key}>{content}</h4>;
    case 5:
      return <h5 key={key}>{content}</h5>;
    case 6:
      return <h6 key={key}>{content}</h6>;
  }
}

function renderBlocks(blocks: MarkdownBlock[], keyPrefix: string): ReactNode[] {
  return blocks.map((block, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (block.type) {
      case 'heading':
        return renderHeading(block.level, block.children, key);
      case 'paragraph':
        return <p key={key}>{renderInlines(block.children, key)}</p>;
      case 'hr':
        return <hr key={key} />;
      case 'code':
        return (
          <div className="md-code-block" key={key}>
            {block.language && <span className="md-code-lang">{block.language}</span>}
            <pre>
              <code>{block.code}</code>
            </pre>
          </div>
        );
      case 'blockquote':
        return <blockquote key={key}>{renderBlocks(block.blocks, key)}</blockquote>;
      case 'list': {
        const ListTag = block.ordered ? 'ol' : 'ul';
        const hasTasks = block.items.some((item) => item.checked !== undefined);
        return (
          <ListTag className={hasTasks ? 'md-task-list' : undefined} key={key}>
            {block.items.map((item, itemIndex) => (
              <li
                key={`${key}-li-${itemIndex}`}
                className={item.checked !== undefined ? 'md-task-item' : undefined}
              >
                {item.checked !== undefined && (
                  <input
                    type="checkbox"
                    checked={item.checked}
                    readOnly
                    tabIndex={-1}
                    aria-label={item.checked ? 'Completed item' : 'Pending item'}
                  />
                )}
                <span>{renderInlines(item.children, `${key}-li-${itemIndex}`)}</span>
              </li>
            ))}
          </ListTag>
        );
      }
      case 'table':
        return (
          <div className="md-table-wrap" key={key}>
            <table>
              <thead>
                <tr>
                  {block.headers.map((header, colIndex) => (
                    <th
                      key={`${key}-h-${colIndex}`}
                      style={{ textAlign: block.alignments[colIndex] ?? 'left' }}
                    >
                      {renderInlines(header, `${key}-h-${colIndex}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIndex) => (
                  <tr key={`${key}-r-${rowIndex}`}>
                    {row.map((cell, colIndex) => (
                      <td
                        key={`${key}-r-${rowIndex}-c-${colIndex}`}
                        style={{ textAlign: block.alignments[colIndex] ?? 'left' }}
                      >
                        {renderInlines(cell, `${key}-r-${rowIndex}-c-${colIndex}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  });
}

export function MarkdownContent({
  content,
  emptyText = 'Nothing to preview yet.',
}: {
  content: string;
  emptyText?: string;
}) {
  const trimmed = content.trim();
  if (!trimmed) {
    return <p className="md-empty">{emptyText}</p>;
  }
  const blocks = parseMarkdown(trimmed);
  return <div className="md-content">{renderBlocks(blocks, 'md')}</div>;
}
