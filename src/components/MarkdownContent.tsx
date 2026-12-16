import React, { useMemo, useState } from 'react';
import { Download, Image as ImageIcon } from 'lucide-react';

function sanitizeClientSvg(rawSvg: string): string | null {
  const match = rawSvg.match(/<svg[\s\S]*?(?:<\/svg>|$)/i);
  if (!match) return null;
  let svg = match[0].trim();
  if (!/<\/svg>$/i.test(svg)) {
    const lastBracket = svg.lastIndexOf('>');
    if (lastBracket === -1) return null;
    svg = `${svg.slice(0, lastBracket + 1)}\n</svg>`;
  }
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:href|xlink:href)\s*=\s*["']\s*(?:javascript:|data:text\/html)[^"']*["']/gi, '');

  if (!/\sxmlns=/.test(svg)) {
    svg = svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/\sviewBox=/i.test(svg)) {
    svg = svg.replace(/<svg\b/i, '<svg viewBox="0 0 1024 1024"');
  }
  return svg;
}

function SvgGraphicCard({ rawSvg }: { rawSvg: string }) {
  const [downloading, setDownloading] = useState(false);

  const sanitizedSvg = useMemo(() => sanitizeClientSvg(rawSvg), [rawSvg]);
  const svgDataUrl = useMemo(
    () => (sanitizedSvg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sanitizedSvg)}` : ''),
    [sanitizedSvg]
  );

  if (!sanitizedSvg) {
    return (
      <pre className="p-3.5 rounded-lg bg-slate-900 text-slate-100 dark:bg-slate-950 border border-slate-800 overflow-x-auto text-xs font-mono leading-relaxed">
        <code>{rawSvg}</code>
      </pre>
    );
  }

  const handleDownloadPng = async () => {
    setDownloading(true);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Image render failed'));
        img.src = svgDataUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = 1024;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = `brivs-image-${Date.now()}.png`;
        a.click();
      }
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="my-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-2.5">
      <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-center p-2">
        <img
          src={svgDataUrl}
          alt="Generated BRIVS AI visual graphic"
          className="max-h-72 w-auto object-contain rounded"
        />
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <ImageIcon className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <span>Rendered Visual Graphic</span>
        </span>
        <button
          type="button"
          disabled={downloading}
          onClick={() => void handleDownloadPng()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-600 text-white font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3 h-3" aria-hidden="true" />
          <span>{downloading ? 'Saving...' : 'Download PNG'}</span>
        </button>
      </div>
    </div>
  );
}

function renderInline(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={match.index} className="font-semibold text-slate-900 dark:text-slate-100">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={match.index}
          className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[0.85em] text-slate-800 dark:text-slate-200"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/.exec(token);
      if (linkMatch) {
        parts.push(
          <a
            key={match.index}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 dark:text-blue-400 underline underline-offset-2 hover:text-blue-700 dark:hover:text-blue-300"
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        parts.push(token);
      }
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export function MarkdownContent({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const elements: React.ReactNode[] = [];
  let listItems: string[] = [];
  let orderedItems: string[] = [];
  let codeLines: string[] = [];
  let codeLang = '';
  let inCode = false;
  let rawSvgLines: string[] = [];
  let inRawSvg = false;

  const flushLists = (keyPrefix: number) => {
    if (listItems.length > 0) {
      elements.push(
        <ul key={`ul-${keyPrefix}`} className="list-disc pl-5 space-y-1.5 text-slate-700 dark:text-slate-300">
          {listItems.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(item)}
            </li>
          ))}
        </ul>
      );
      listItems = [];
    }
    if (orderedItems.length > 0) {
      elements.push(
        <ol key={`ol-${keyPrefix}`} className="list-decimal pl-5 space-y-1.5 text-slate-700 dark:text-slate-300">
          {orderedItems.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(item)}
            </li>
          ))}
        </ol>
      );
      orderedItems = [];
    }
  };

  lines.forEach((line, idx) => {
    const trimmed = line.trim();

    if (inRawSvg) {
      rawSvgLines.push(line);
      if (/<\/svg>/i.test(trimmed)) {
        inRawSvg = false;
        elements.push(<SvgGraphicCard key={`rawsvg-${idx}`} rawSvg={rawSvgLines.join('\n')} />);
        rawSvgLines = [];
      }
      return;
    }

    if (trimmed.startsWith('```')) {
      flushLists(idx);
      if (!inCode) {
        inCode = true;
        codeLang = trimmed.slice(3).trim().toLowerCase();
        codeLines = [];
      } else {
        inCode = false;
        const codeBody = codeLines.join('\n');
        const isSvgBlock =
          (codeLang === 'svg' || codeLang === 'xml' || codeLang === 'html' || codeLang === '') &&
          /<svg\b/i.test(codeBody);
        if (isSvgBlock) {
          elements.push(<SvgGraphicCard key={`svg-${idx}`} rawSvg={codeBody} />);
        } else {
          elements.push(
            <pre
              key={`code-${idx}`}
              className="p-3.5 rounded-lg bg-slate-900 text-slate-100 dark:bg-slate-950 border border-slate-800 overflow-x-auto text-xs font-mono leading-relaxed"
            >
              <code>{codeBody}</code>
            </pre>
          );
        }
        codeLang = '';
      }
      return;
    }

    if (inCode) {
      codeLines.push(line);
      return;
    }

    if (/^<svg\b/i.test(trimmed)) {
      flushLists(idx);
      if (/<\/svg>/i.test(trimmed)) {
        elements.push(<SvgGraphicCard key={`inlinesvg-${idx}`} rawSvg={trimmed} />);
      } else {
        inRawSvg = true;
        rawSvgLines = [line];
      }
      return;
    }

    if (!trimmed) {
      flushLists(idx);
      return;
    }

    if (trimmed.startsWith('### ')) {
      flushLists(idx);
      elements.push(
        <h4 key={idx} className="text-sm font-semibold text-slate-900 dark:text-slate-100 pt-2">
          {renderInline(trimmed.slice(4))}
        </h4>
      );
      return;
    }

    if (trimmed.startsWith('## ')) {
      flushLists(idx);
      elements.push(
        <h3 key={idx} className="text-base font-semibold text-slate-900 dark:text-slate-100 pt-2">
          {renderInline(trimmed.slice(3))}
        </h3>
      );
      return;
    }

    if (trimmed.startsWith('# ')) {
      flushLists(idx);
      elements.push(
        <h2 key={idx} className="text-lg font-semibold text-slate-900 dark:text-slate-100 pt-2">
          {renderInline(trimmed.slice(2))}
        </h2>
      );
      return;
    }

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      if (orderedItems.length > 0) flushLists(idx);
      listItems.push(trimmed.slice(2));
      return;
    }

    const orderedMatch = /^\d+\.\s+(.*)$/.exec(trimmed);
    if (orderedMatch) {
      if (listItems.length > 0) flushLists(idx);
      orderedItems.push(orderedMatch[1]);
      return;
    }

    flushLists(idx);
    elements.push(
      <p key={idx} className="leading-relaxed text-slate-700 dark:text-slate-300">
        {renderInline(trimmed)}
      </p>
    );
  });

  if (inRawSvg && rawSvgLines.length > 0) {
    elements.push(<SvgGraphicCard key="rawsvg-tail" rawSvg={rawSvgLines.join('\n')} />);
  }
  if (inCode && codeLines.length > 0) {
    const tailBody = codeLines.join('\n');
    if (/<svg\b/i.test(tailBody)) {
      elements.push(<SvgGraphicCard key="svg-tail" rawSvg={tailBody} />);
    } else {
      elements.push(
        <pre
          key="code-tail"
          className="p-3.5 rounded-lg bg-slate-900 text-slate-100 dark:bg-slate-950 border border-slate-800 overflow-x-auto text-xs font-mono leading-relaxed"
        >
          <code>{tailBody}</code>
        </pre>
      );
    }
  }

  flushLists(lines.length);

  return <div className="space-y-2.5 text-[15px]">{elements}</div>;
}
