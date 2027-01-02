import type { Scene } from "../scene.ts"

type Line = NonNullable<Scene["chat"]>[number]

const SMALL = [
  ["what's the weather on Saturday", "Dry until four, then showers."],
  ["how much is six hours at 80", "480."],
  ["and with 25% tax", "600."],
  ["find me a quieter dishwasher", "Two under 42 dB fit your kitchen. The Bosch one is in stock, the Miele takes three weeks."],
  ["bosch", "Noted. I have not ordered anything."],
  ["how do I say 'see you at the gate' in Danish", "Vi ses ved lågen."],
  ["summarise the letter from the council", "They repave your street from the 9th to the 13th. No parking, the bins go to the corner."],
  ["ok thanks", "Sure."],
  ["what did I decide about the newsletter tool", "You stayed with the one you have, because moving the archive costs a weekend."],
  ["turn these notes into five bullet points", "Here they are, without the part about the venue, which was a question."],
  ["add the venue", "Then the fifth: 'Venue: the hall or the barn?'"],
  ["which train gets me to Aarhus before ten", "The 6:54, it arrives 9:41. The next one is too late."],
  ["what's 18% of 2,340", "421.20."],
  ["write a short thank you to the printer", "Here: 'The covers came out beautifully, thank you for the extra night.' Not sent."],
  ["I sent it", "Nice."],
  ["is the library open on the 6th", "Yes, 10 to 16."],
  ["collect what people said about the new menu", "Eleven comments: seven like the soup, three want prices on the board, one found it loud."],
  ["prices on the board, good idea", "Agreed, three of eleven asked for it."],
] as const

export function past(days: number, told: readonly Line[]): Line[] {
  const small = Array.from({ length: days * 3 }, (_, n): Line[] => {
    const [asked, said] = SMALL[n % SMALL.length] as (typeof SMALL)[number]
    const hours = (days - n / 3) * 24 - 3
    return [
      { who: "owner", text: asked, hours },
      { who: "bot", text: said, hours: hours - 0.02 },
    ]
  }).flat()
  return [...small, ...told].filter((line) => line.hours > 0).sort((a, b) => b.hours - a.hours)
}
