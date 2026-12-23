import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { sshConfigHosts } from "@sma1lboy/rove-core/machines/add/ssh-hosts.ts"
import { expect, it } from "vitest"

it("offers the computers ~/.ssh/config names, not patterns, git hosts or names ssh would read as options", () => {
  const dir = mkdtempSync(join(tmpdir(), "rove-ssh-hosts-"))
  try {
    mkdirSync(join(dir, "conf.d"))
    writeFileSync(join(dir, "conf.d", "work.conf"), "Host build\n  User ci\n")
    writeFileSync(
      join(dir, "config"),
      [
        "Include conf.d/*.conf",
        "Host studio desk",
        "  HostName 10.0.0.7",
        "Host *",
        "  HostName nope",
        "Host gh",
        "  HostName github.com",
        "Host github.com !x -oProxyCommand=x",
        'Host="quoted"',
        "Match host studio",
        "  HostName other",
      ].join("\n"),
    )
    expect(sshConfigHosts(join(dir, "config"))).toEqual([
      { host: "build" },
      { host: "studio", address: "10.0.0.7" },
      { host: "desk", address: "10.0.0.7" },
      { host: "quoted" },
    ])
    expect(sshConfigHosts(join(dir, "none"))).toEqual([])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
