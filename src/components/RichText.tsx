import React from 'react';

interface RichTextProps {
  text: string;
  highlightTokens?: boolean;
}

function renderInline(line: string, highlightTokens: boolean): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\[(?:AADHAAR|PAN|IFSC|UPI|PHONE|EMAIL|CARD|SSN|IBAN|IP_ADDR|DOB|MRN|PERSON|ADDRESS|TERM|REDACTED_[A-Z_]+)(?:_\d+)?\])/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key++} className="font-semibold text-slate-900 dark:text-slate-100">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key++}
          className="font-mono text-[0.86em] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-teal-800 dark:text-teal-300"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (highlightTokens && token.startsWith('[') && token.endsWith(']')) {
      parts.push(
        <span
          key={key++}
          className="font-mono text-[0.84em] font-medium px-1 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border border-teal-200/70 dark:border-teal-800/70"
        >
          {token}
        </span>
      );
    } else {
      parts.push(token);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts;
}

export const RichText: React.FC<RichTextProps> = ({ text, highlightTokens = true }) => {
  const lines = text.split('\n');
  const elements: React.ReactNode[] = [];
  let listItems: string[] = [];
  let orderedItems: string[] = [];
  let key = 0;

  const flushLists = () => {
    if (listItems.length > 0) {
      elements.push(
        <ul key={key++} className="list-disc pl-5 space-y-1.5 text-[15px] leading-relaxed">
          {listItems.map((item, idx) => (
            <li key={idx}>{renderInline(item, highlightTokens)}</li>
          ))}
        </ul>
      );
      listItems = [];
    }
    if (orderedItems.length > 0) {
      elements.push(
        <ol key={key++} className="list-decimal pl-5 space-y-1.5 text-[15px] leading-relaxed">
          {orderedItems.map((item, idx) => (
            <li key={idx}>{renderInline(item, highlightTokens)}</li>
          ))}
        </ol>
      );
      orderedItems = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      flushLists();
      continue;
    }

    if (line.startsWith('- ')) {
      if (orderedItems.length > 0) flushLists();
      listItems.push(line.slice(2));
      continue;
    }

    const ordMatch = line.match(/^\d+\.\s+(.*)$/);
    if (ordMatch) {
      if (listItems.length > 0) flushLists();
      orderedItems.push(ordMatch[1]);
      continue;
    }

    flushLists();

    if (line.startsWith('> ')) {
      elements.push(
        <div
          key={key++}
          className="rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-[14px] leading-relaxed text-slate-700 dark:text-slate-300"
        >
          {renderInline(line.slice(2), highlightTokens)}
        </div>
      );
      continue;
    }

    if (line.startsWith('*') && line.endsWith('*') && !line.startsWith('**')) {
      elements.push(
        <p key={key++} className="text-xs text-slate-500 dark:text-slate-400 italic leading-relaxed">
          {line.slice(1, -1)}
        </p>
      );
      continue;
    }

    elements.push(
      <p key={key++} className="text-[15px] leading-relaxed">
        {renderInline(line, highlightTokens)}
      </p>
    );
  }

  flushLists();
  return <div className="space-y-3">{elements}</div>;
};
