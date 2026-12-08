import { useState, type ReactNode } from 'react';

function inline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|~~[^~]+~~|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    const key = `${keyPrefix}-${index++}`;
    if (token.startsWith('**')) nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith('`')) nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    else if (token.startsWith('*')) nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    else if (token.startsWith('~~')) nodes.push(<del key={key}>{token.slice(2, -2)}</del>);
    else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (link) {
        const href = /^https?:\/\//i.test(link[2] ?? '') ? link[2] : undefined;
        nodes.push(
          href ? (
            <a key={key} href={href} target="_blank" rel="noreferrer noopener">
              {link[1]}
            </a>
          ) : (
            link[1]
          ),
        );
      } else nodes.push(token);
    }
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard unavailable — the code itself stays readable */
    }
  };
  return (
    <div className="ws-code-block">
      <div className="ws-code-head">
        <span className="ws-code-lang">{language || 'code'}</span>
        <button type="button" className="ws-code-copy" onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre>
        <code data-language={language}>{code}</code>
      </pre>
    </div>
  );
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\||\|$/g, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableDivider(line: string): boolean {
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell));
}

function isTableRow(line: string): boolean {
  return line.trim().startsWith('|') && line.trim().endsWith('|') && line.includes('|', 1);
}

/**
 * Deliberately small Markdown subset rendered as React nodes. Agent output is
 * untrusted, so nothing is inserted with dangerouslySetInnerHTML.
 *
 * Supported: headings, bold/italic/strikethrough, inline code, links,
 * fenced code blocks (with copy), unordered/ordered lists, blockquotes,
 * horizontal rules and GFM pipe tables.
 */
export function Markdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let index = 0;
  let key = 0;
  while (index < lines.length) {
    const line = lines[index] ?? '';
    if (line.trim().startsWith('```')) {
      const language = line.trim().slice(3).trim();
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !(lines[index] ?? '').trim().startsWith('```')) {
        code.push(lines[index] ?? '');
        index += 1;
      }
      index += 1;
      blocks.push(<CodeBlock key={`code-${key++}`} language={language} code={code.join('\n')} />);
      continue;
    }
    if (/^(\s*)(---|\*\*\*|___)\s*$/.test(line)) {
      blocks.push(<hr key={`hr-${key++}`} />);
      index += 1;
      continue;
    }
    if (isTableRow(line) && index + 1 < lines.length && isTableDivider(lines[index + 1] ?? '')) {
      const header = splitTableRow(line);
      const rows: string[][] = [];
      index += 2;
      while (index < lines.length && isTableRow(lines[index] ?? '')) {
        rows.push(splitTableRow(lines[index] ?? ''));
        index += 1;
      }
      blocks.push(
        <table key={`table-${key++}`}>
          <thead>
            <tr>
              {header.map((cell, cellIndex) => (
                <th key={cellIndex}>{inline(cell, `th-${key}-${cellIndex}`)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex}>{inline(cell, `td-${key}-${rowIndex}-${cellIndex}`)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      );
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading && heading[1]) {
      const level = heading[1].length;
      const text = heading[2] ?? '';
      const children = inline(text, `h-${key}`);
      if (level === 1) blocks.push(<h1 key={`h-${key++}`}>{children}</h1>);
      else if (level === 2) blocks.push(<h2 key={`h-${key++}`}>{children}</h2>);
      else if (level === 3) blocks.push(<h3 key={`h-${key++}`}>{children}</h3>);
      else blocks.push(<h4 key={`h-${key++}`}>{children}</h4>);
      index += 1;
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*[-*+]\s+/.test(lines[index] ?? '')) {
        items.push((lines[index] ?? '').replace(/^\s*[-*+]\s+/, ''));
        index += 1;
      }
      blocks.push(
        <ul key={`ul-${key++}`}>
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{inline(item, `li-${key}-${itemIndex}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*\d+\.\s+/.test(lines[index] ?? '')) {
        items.push((lines[index] ?? '').replace(/^\s*\d+\.\s+/, ''));
        index += 1;
      }
      blocks.push(
        <ol key={`ol-${key++}`}>
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{inline(item, `oli-${key}-${itemIndex}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }
    if (line.trim().startsWith('>')) {
      const quote: string[] = [];
      while (index < lines.length && (lines[index] ?? '').trim().startsWith('>')) {
        quote.push((lines[index] ?? '').replace(/^\s*>\s?/, ''));
        index += 1;
      }
      blocks.push(
        <blockquote key={`bq-${key++}`}>{inline(quote.join(' '), `bq-${key}`)}</blockquote>,
      );
      continue;
    }
    if (line.trim() === '') {
      index += 1;
      continue;
    }
    const paragraph: string[] = [];
    while (
      index < lines.length &&
      (lines[index] ?? '').trim() !== '' &&
      !/^\s*([-*+]|\d+\.)\s+/.test(lines[index] ?? '') &&
      !(lines[index] ?? '').trim().startsWith('```') &&
      !/^(#{1,4})\s+/.test(lines[index] ?? '') &&
      !(lines[index] ?? '').trim().startsWith('>') &&
      !/^(\s*)(---|\*\*\*|___)\s*$/.test(lines[index] ?? '') &&
      !isTableRow(lines[index] ?? '')
    ) {
      paragraph.push((lines[index] ?? '').trim());
      index += 1;
    }
    blocks.push(<p key={`p-${key++}`}>{inline(paragraph.join(' '), `p-${key}`)}</p>);
  }
  return <div className="prose">{blocks}</div>;
}
