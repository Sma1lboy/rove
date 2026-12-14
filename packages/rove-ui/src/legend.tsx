export function Legend({ text }: { readonly text: string }) {
  return (
    <span className="inline-flex flex-wrap gap-x-3 gap-y-0">
      {text
        .split("·")
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => (
          <span key={part}>{part}</span>
        ))}
    </span>
  )
}
