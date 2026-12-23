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

it("reads Include globs and HostName tokens the way ssh does", () => {
  const dir = mkdtempSync(join(tmpdir(), "rove-ssh-hosts-"))
  try {
    mkdirSync(join(dir, "conf.d"))
    writeFileSync(join(dir, "conf.d", "10-lab.conf"), "Host lab\n  HostName %h.tail1.ts.net\n")
    writeFileSync(join(dir, "conf.d", "1-old.conf"), "Host old\n")
    writeFileSync(join(dir, "conf.d", "20-lab.conf.bak"), "Host backup\n")
    writeFileSync(join(dir, "conf.d", ".10-hidden.conf"), "Host hidden\n")
    writeFileSync(
      join(dir, "config"),
      ["Include conf.d/??-*.conf", "Host gitlab", "  HostName %h.com", "Host pct", "  HostName 100%%.lan"].join("\n"),
    )
    expect(sshConfigHosts(join(dir, "config"))).toEqual([
      { host: "lab", address: "lab.tail1.ts.net" },
      { host: "pct", address: "100%.lan" },
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
