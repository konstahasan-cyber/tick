function inline(value: string) {
  return value
    .split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g)
    .map((v, i) => {
      if (i % 2 === 0) return v;
      if (v.startsWith("**")) return <strong key={i}>{v.slice(2, -2)}</strong>;
      if (v.startsWith("*")) return <em key={i}>{v.slice(1, -1)}</em>;
      if (v.startsWith("`")) return <code key={i}>{v.slice(1, -1)}</code>;
      const [title, url] = v.slice(1, -1).split("](");
      return /^https?:\/\//.test(url) ? (
        <a key={i} target="_blank" rel="noopener noreferrer" href={url}>
          {title}
        </a>
      ) : (
        v
      );
    });
}
export function Markdown({ value }: { value: string }) {
  if (!value) return null;
  return (
    <div style={{ overflowWrap: "anywhere" }}>
      {value.split("\n").map((line, i) => {
        if (/^#{1,6} /.test(line)) return <h3 key={i}>{inline(line.replace(/^#+ /, ""))}</h3>;
        if (line.startsWith("> ")) return <blockquote key={i}>{inline(line.slice(2))}</blockquote>;
        return <div key={i}>{inline(line.replace(/^[-*] /, "• ") || " ")}</div>;
      })}
    </div>
  );
}
