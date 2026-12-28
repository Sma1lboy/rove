/** One KaTeX policy for every place that draws math: nothing in a formula may link, load or run away. */
export const TEX_OPTIONS = {
  strict: "ignore",
  trust: false,
  maxSize: 50,
  maxExpand: 1000,
  errorColor: "var(--error)",
} as const
