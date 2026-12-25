"use client"
import { CommandPill } from "@/components/site/command"
import { buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { CelestialPlate } from "@sma1lboy/rove-ui/celestial.tsx"
import Link from "next/link"

export function Hero() {
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] items-center gap-x-10 gap-y-2 pt-6 pb-16 sm:pt-12 sm:pb-20 lg:grid-cols-[minmax(0,1fr)_31rem]">
      <CelestialPlate className="w-72! justify-self-center sm:w-96! lg:order-last lg:w-full!" />
      <div className="flex min-w-0 flex-col items-start gap-6">
        <h1 className="max-w-xl text-balance font-semibold text-[2.6rem] leading-[1.05] tracking-tight sm:text-6xl">
          Your first ADE UI components
        </h1>
        <p className="max-w-xl text-pretty text-lg text-muted-foreground leading-relaxed">
          Session lists, agent status, chat, menus, dialogs and settings rows for an app that runs coding agents. One
          command copies the source into your React project, and the files are yours to change.
        </p>
        <div className="flex max-w-full flex-wrap items-center gap-2.5">
          <Link href="/installation" className={buttonClass({ tone: "primary", size: "xl" })}>
            Get started
          </Link>
          <Link href="/components" className={buttonClass({ tone: "raised", size: "xl" })}>
            Browse components
          </Link>
        </div>
        <CommandPill run="add @rove/button" />
      </div>
    </section>
  )
}
