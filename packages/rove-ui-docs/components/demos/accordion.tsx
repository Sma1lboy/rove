import { Accordion } from "@sma1lboy/rove-ui/display/accordion.tsx"

export default function AccordionDemo() {
  return (
    <div className="w-full max-w-sm">
      <Accordion
        defaultValue={["worktree"]}
        items={[
          {
            id: "worktree",
            title: "Where does a session keep its files?",
            content: "In its own git worktree, next to your repo. Two sessions never edit the same checkout.",
          },
          {
            id: "engine",
            title: "Which engines can I use?",
            content: "Any CLI you have installed: Claude Code, Codex, opencode and others.",
          },
          {
            id: "cloud",
            title: "Does my code leave this computer?",
            content: "No. Rove runs on your machine and talks to the engines you already use.",
          },
        ]}
      />
    </div>
  )
}
