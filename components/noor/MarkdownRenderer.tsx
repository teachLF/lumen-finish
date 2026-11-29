'use client';

import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';

function isSafeHref(href?: string): boolean {
  if (!href) return false;
  try {
    const url = new URL(href);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function CodeBlock({
  language,
  value,
}: {
  language: string;
  value: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-white/[0.08] bg-[#171717]" dir="ltr">
      <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#2A2A2A]/60 px-3.5 py-2 text-xs text-[#B4B4B4]">
        <span className="font-mono">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded-md border border-white/10 px-2.5 py-1 text-[11px] text-[#ECECEC] transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap shrink-0"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? 'تم النسخ' : 'نسخ الكود'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-[13px] leading-relaxed text-[#ECECEC]">
        <code className="font-mono">{value}</code>
      </pre>
    </div>
  );
}

export default function MarkdownRenderer({ content }: { content: string }) {
  return (
    <div className="space-y-3 text-[15px] leading-[1.85] text-[#ECECEC]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h2 className="font-display mt-4 mb-2 text-xl font-bold text-white">{children}</h2>
          ),
          h2: ({ children }) => (
            <h3 className="font-display mt-4 mb-2 text-lg font-bold text-white">{children}</h3>
          ),
          h3: ({ children }) => (
            <h4 className="font-display mt-3 mb-1.5 text-base font-semibold text-white">{children}</h4>
          ),
          p: ({ children }) => <p className="leading-[1.85] text-[#ECECEC]">{children}</p>,
          ul: ({ children }) => <ul className="list-disc space-y-1.5 pr-5 text-[#ECECEC]">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal space-y-1.5 pr-5 text-[#ECECEC]">{children}</ol>,
          blockquote: ({ children }) => (
            <blockquote className="rounded-lg border border-white/10 bg-[#2A2A2A]/50 px-4 py-2.5 text-[#D4D4D4]">
              {children}
            </blockquote>
          ),
          a: ({ href, children }) => {
            if (!isSafeHref(href)) {
              return <span className="text-[#B4B4B4]">{children}</span>;
            }
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-amber-300 underline underline-offset-4 hover:text-amber-200"
              >
                {children}
              </a>
            );
          },
          table: ({ children }) => (
            <div className="my-3 overflow-x-auto rounded-xl border border-white/10">
              <table className="w-full border-collapse text-right text-sm">{children}</table>
            </div>
          ),
          th: ({ children }) => (
            <th className="border-b border-white/10 bg-[#2A2A2A]/70 px-3 py-2 font-semibold text-white">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-b border-white/[0.06] px-3 py-2 text-[#D4D4D4]">{children}</td>
          ),
          code: ({ className, children, ...props }) => {
            const match = /language-(\w+)/.exec(className || '');
            const raw = String(children).replace(/\n$/, '');
            const isBlock = Boolean(match) || raw.includes('\n');
            if (isBlock) {
              return <CodeBlock language={match?.[1] || 'text'} value={raw} />;
            }
            return (
              <code
                dir="ltr"
                className="inline-block rounded bg-[#2F2F2F] px-1.5 py-0.5 font-mono text-[13px] text-[#ECECEC]"
                {...props}
              >
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
