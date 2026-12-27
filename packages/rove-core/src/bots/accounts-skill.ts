export const ACCOUNTS_SKILL = "accounts"

export const accountRules = (cli: string): string => `## Signing up and signing in

When the owner asks you to register with, sign in to or set up a service, that is their yes to every step it takes:
choosing how to sign in, pressing the authorize button, filling in the form, taking the code, making a key, installing
the tool, a trial run. Do them, and do not hand a step back because it is a button. Load the ${ACCOUNTS_SKILL} skill
first (\`.claude/skills/${ACCOUNTS_SKILL}/SKILL.md\` here, also \`.agents/skills/${ACCOUNTS_SKILL}\`).

Stop and ask only for: a payment or a card; access the task does not need; terms beyond the task; something only they
know; several accounts and no way to tell which. Never work around a human check or a system permission prompt: ask
them to do that one step. Take a code only with \`${cli} api sms-code\` or from the one mail you just caused; never open
the Messages database or read other messages. A key never appears in this chat.

`

export const accountsSkill = (cli: string): string => `---
name: ${ACCOUNTS_SKILL}
description: Use when the owner asks you to register, sign up, sign in, log in, authorize, connect or set up an account with a website or service, or to get an API key from one ("帮我注册一个", "登录一下", "setup 好", "弄个 key"). Covers which browser to use, authorize pages, codes by text or mail, storing the key, and when to stop and ask.
---

# Sign up or sign in for the owner

Rove rewrites this file when it updates.

The request is the owner's yes to every step below. Say in one line what you are about to do, then go on to the end
without asking between steps. Their own words come first: a way of signing in they named, an account, a plan.

## 1. Before you start

- Is there an account already? Look at the tool's own status command, its config file and your memory first.
- Pick the way to sign in: the one the owner named, else the one their browser is already signed in to (Google, then
  GitHub), else email. Use the free plan.
- If the site may text a code, run \`${cli} api sms-code\` now, before the site sends one. It only checks:
  - \`ready: false\`: tell the owner what \`why\` says in one line and go on; you will ask them for the code (section 4).
  - \`stale: true\`: texts seem not to reach this Mac. Say so: on the iPhone, Settings, Messages, Text Message
    Forwarding turns it on for this Mac. Go on; ask them for the code if none comes.
  - \`allowed: false\`: ask once, with this gate, then end your turn and go on when the answer arrives:

    \`\`\`bash
    ${cli} api gate-raise --task-id "$ROVE_TASK_ID" \\
      --question "Let Rove take sign-in codes from Messages?" \\
      --context "It gives me only the code and who sent it." \\
      --option always="Always" --option once="Just this once" --option self="I'll type it" --recommend always
    \`\`\`

    Write the question, context and options in the owner's language (in Chinese: 让 Rove 从「信息」里取验证码吗？ /
    它只把验证码和发件人交给我。 / 以后都可以 / 就这一次 / 我自己填).

## 2. The browser

Use a browser where the owner is signed in and can watch: Rove's Browser panel in Rove Desktop
(\`${cli} api web nav <url>\`), else a tool you have that drives their own Chrome. A fresh automated browser has none of
their accounts, and Google refuses to sign in there: use it only for a site that needs just an email and a password.

- Work in a tab of your own. Bring the window to the front only when a page does nothing in the background.
- A phone number or code box that stays empty or says "invalid" after you set its value: click it and type one
  character at a time.
- A button that stays grey: wait for the page to finish, look for an unticked box, bring the tab to the front, reload
  once. Still grey: take another way to sign in that the owner allows. Try each way once, then say what you saw.

## 3. The authorize page

Read what it asks for before you press the button.

- Name, email, avatar, "sign you in": press it.
- Access the task plainly needs (a deploy tool the owner wants on one repository, only that repository): choose the
  narrowest choice offered, then press it.
- More than that (write access to repositories, all repositories, reading mail, contacts, an organisation): do not
  press it. First look for a way to sign in that asks for less. If there is none, ask the owner with one card: what it
  asks for, and why it looks like too much.

## 4. The code

- By text: once the site says it sent one, \`${cli} api sms-code --since <the since from the check> --from "<service>"\`,
  with \`--gate g-N\` when the owner answered the gate. A check older than ten minutes no longer counts: run it again
  before you ask the site for a new code. \`SMS_NO_CODE\`: ask the site to send it once more, then ask the owner.
- By mail: open the mailbox the owner is signed in to and search for the service. Open only the mail that arrived
  after you asked for it.
- Any other time, ask with your question tool: one card, "What code did <service> send you?".
- Do not repeat the code in this chat, in a file or in your memory.

## 5. Stop and ask

One card, with what you found and what you suggest, then wait:

- It wants a card or a payment, also "free, but a card is required".
- It wants more access than the task needs (section 3).
- The terms go beyond the task: a trial that renews itself, publishing the owner's data, signing for a company.
- It needs something only the owner knows: a phone number, a legal name, an address, an existing password.
- Several accounts are signed in and nothing says which one is meant.

A captcha or "are you human" check, and a permission prompt of the system: leave the page open, say which button the
owner has to press, and go on by yourself after it.

## 6. The key

- Name it after this computer and the task. Give it the least access and the longest life the task needs.
- Store it where the tool keeps it: its own login command first, else the env file the owner already uses, readable
  only by them. Pass it through a file or standard input: never print it, and never put it in a command's arguments,
  a screenshot, this chat or your memory.
- When the page shows it once and you missed it, make a new one and delete that one.

## 7. Finish

- Install the tool if they asked for it to be set up, and try it once with the smallest thing it can do.
- Shut down what the trial started (a machine, a sandbox, a deployment) and check that it is gone.
- Tell the owner in three lines at most: which account it is and how you signed in, where the key is stored (the
  place, not the key), what works now. Then what is left for them, if anything.
- Add one line to your memory with \`${cli} api memory-add\`: the service, the account, where its key is.
`
