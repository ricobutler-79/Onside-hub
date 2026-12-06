// Renders a template or signed document's text. Deliberately tiny and safe:
// "# " and "## " lines are headings, "- " lines are bullets, blank lines
// separate paragraphs. Everything is plain text — no HTML is ever interpreted.

export function DocumentText({ text }: { text: string }) {
  const blocks = text.replace(/\r\n/g, '\n').split(/\n{2,}/);
  return (
    <div className="document-text">
      {blocks.map((block, i) => {
        const trimmed = block.trim();
        if (!trimmed) return null;
        if (trimmed.startsWith('## ')) return <h3 key={i}>{trimmed.slice(3)}</h3>;
        if (trimmed.startsWith('# ')) return <h2 key={i}>{trimmed.slice(2)}</h2>;
        const lines = trimmed.split('\n');
        if (lines.every((line) => line.startsWith('- '))) {
          return (
            <ul key={i}>
              {lines.map((line, j) => <li key={j}>{line.slice(2)}</li>)}
            </ul>
          );
        }
        return <p key={i}>{trimmed}</p>;
      })}
    </div>
  );
}
