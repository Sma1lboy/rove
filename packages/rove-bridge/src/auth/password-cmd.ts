import { join } from "node:path"
import { promptHidden as promptHiddenSecret } from "@sma1lboy/rove-core/lib/node/process/prompt-hidden.ts"
import { writeSignInMode } from "./sign-in.ts"
import {
  EMPTY_LOCKOUT,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  clearPassword,
  hashPassword,
  webPasswordPaths,
  writeLockout,
  writePassword,
} from "./web-password.ts"

export function promptHidden(question: string): Promise<string> {
  return promptHiddenSecret(question, { nonTtyError: "--set-password needs an interactive terminal" })
}

export async function runPasswordAction(
  action: "set-password" | "clear-password" | "unlock",
  bridgeDir: string,
  prompt: (question: string) => Promise<string> = promptHidden,
): Promise<number> {
  const paths = webPasswordPaths(bridgeDir)
  if (action === "unlock") {
    writeLockout(paths.lockout, EMPTY_LOCKOUT)
    console.log("password login unlocked")
    return 0
  }
  if (action === "clear-password") {
    console.log(clearPassword(paths.password) ? "browser password removed" : "no browser password was set")
    writeLockout(paths.lockout, EMPTY_LOCKOUT)
    return 0
  }
  const first = await prompt("New browser password: ")
  if (first.length < MIN_PASSWORD_LENGTH || first.length > MAX_PASSWORD_LENGTH) {
    console.error(`the password must be ${MIN_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} characters; nothing changed`)
    return 1
  }
  if ((await prompt("Again: ")) !== first) {
    console.error("the two entries differ; nothing changed")
    return 1
  }
  writePassword(paths.password, await hashPassword(first))
  writeLockout(paths.lockout, EMPTY_LOCKOUT)
  writeSignInMode(join(bridgeDir, "config.json"), "password")
  console.log(
    `browser password set (${paths.password}). A page without a token now shows a password field;\neach login gets its own device token (see --list-devices).`,
  )
  return 0
}
