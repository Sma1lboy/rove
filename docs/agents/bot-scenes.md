# Bot scenes

When does a bot speak up by itself, and when does it stay quiet? Each scene is an invented situation with a known answer. Real Claude plays the bot and a script scores it; no model judges.

Run them before and after you change a wake-up text, a bot's `AGENTS.md` or what a wake-up carries, and put both results in the PR.

```bash
cd packages/rove-harness
bun run bot-scenes --save before.json          # on the old commit
bun run bot-scenes --against before.json       # on yours
bun run bot-scenes --only 'hard|unfinished' --times 1 --show
```

All scenes, three times each, take about four minutes and use your quota. An empty home has no sign-in, so set `ANTHROPIC_API_KEY`, or `ANTHROPIC_BASE_URL` with its token. Never run them in CI.

## What a run does

1. `stage.ts` makes a throwaway Rove home with one bot: its `SOUL.md`, memories, open list, files, the chat so far and what the other bots said (`said`). `AGENTS.md` and the wake-up text come from the code under test.
2. `rove`, `gh`, `curl` and `lark-cli` are stand-ins (`stand-in.ts`). They write down each call and give the scene's answer. Memory commands really change the bot's files.
3. Claude runs there without web tools, in a sandbox that cannot read your home or reach the network from a command.
4. `scene.ts` scores: spoke or quiet, which planted clues it looked up (`looks`), what the message must have (`says`) and must not have (`never`).

`--against` compares only scenes that did not change between the two runs. A cost unit weighs tokens: fresh input 1, cache write 2, cache read 0.1, output 5.

## Adding a scene

- Invent it. Never use a real chat, name or file of the owner's.
- Keep as many scenes that want quiet as scenes that want a message.
- A new scene is for a behaviour you are about to change, and it should fail before the change.
- A `✗` can be the scene's fault. Read the message with `--show`, and the whole run with `--keep`.

## What they cannot tell

Most chats are short; `scenes/past.ts` makes a longer one of two weeks. A bot with months of real chat behind it still behaves worse than these do. They also do not say whether a message reads well: read those yourself.
