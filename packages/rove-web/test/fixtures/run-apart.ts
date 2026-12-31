export async function runApart(
  command: string[],
  options: { stdin?: string; cwd?: string; env?: Record<string, string> } = {},
) {
  const { stdin = "", ...rest } = options
  const run = Bun.spawn(command, { ...rest, stdin: Buffer.from(stdin), stdout: "pipe", stderr: "pipe" })
  const [out, err, code] = await Promise.all([
    new Response(run.stdout).text(),
    new Response(run.stderr).text(),
    run.exited,
  ])
  if (code !== 0) throw new Error(err)
  return out
}

export const lastLine = (out: string) => JSON.parse(out.trim().split("\n").at(-1) ?? "")
