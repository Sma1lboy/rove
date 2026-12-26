export async function readable(el: { innerText(): Promise<string> }, ms = 5000): Promise<string> {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) {
    const words = await el.innerText()
    if (words.trim() !== "") return words
  }
  return el.innerText()
}
