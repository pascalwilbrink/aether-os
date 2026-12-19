import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Markdown as a page shows it. It may come from anyone (an agent, an
 * import), so it's only ever data: HTML in it isn't rendered, links with a
 * scheme such as `javascript:` lose it, and images aren't fetched (that would
 * tell another server who reads the page): their text links to them.
 *
 * Imported from `@aether-os/harmonia/markdown`, apart from the main entry, so
 * pages without Markdown don't load it.
 */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="space-y-4 text-sm leading-relaxed break-words text-zinc-700 dark:text-zinc-300">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h2 className="pt-2 text-xl font-semibold text-zinc-900 dark:text-zinc-50">
              {children}
            </h2>
          ),
          h2: ({ children }) => (
            <h3 className="pt-2 text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              {children}
            </h3>
          ),
          h3: ({ children }) => (
            <h4 className="pt-1 text-base font-semibold text-zinc-900 dark:text-zinc-50">
              {children}
            </h4>
          ),
          h4: ({ children }) => (
            <h5 className="font-semibold text-zinc-900 dark:text-zinc-50">
              {children}
            </h5>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              rel="noreferrer nofollow"
              className="text-violet-600 underline dark:text-violet-400"
            >
              {children}
            </a>
          ),
          img: ({ src, alt }) => (
            <a
              href={typeof src === "string" ? src : undefined}
              rel="noreferrer nofollow"
              className="text-violet-600 underline dark:text-violet-400"
            >
              {alt || "Image"}
            </a>
          ),
          ul: ({ children }) => (
            <ul className="list-disc space-y-1 pl-6">{children}</ul>
          ),
          ol: ({ children, start }) => (
            <ol start={start} className="list-decimal space-y-1 pl-6">
              {children}
            </ol>
          ),
          blockquote: ({ children }) => (
            <blockquote className="space-y-2 border-l-2 border-violet-300 pl-4 text-zinc-500 dark:border-violet-500/40">
              {children}
            </blockquote>
          ),
          code: ({ children }) => (
            <code className="rounded bg-zinc-100 px-1 py-0.5 font-mono text-[0.9em] text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100">
              {children}
            </code>
          ),
          pre: ({ children }) => (
            <pre className="overflow-x-auto rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-xs dark:border-zinc-800 dark:bg-zinc-950 [&_code]:bg-transparent [&_code]:p-0">
              {children}
            </pre>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-left">{children}</table>
            </div>
          ),
          th: ({ children }) => (
            <th className="border-b border-zinc-200 px-3 py-2 font-medium text-zinc-900 dark:border-zinc-800 dark:text-zinc-100">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-b border-zinc-200 px-3 py-2 align-top dark:border-zinc-800">
              {children}
            </td>
          ),
          hr: () => <hr className="border-zinc-200 dark:border-zinc-800" />,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
