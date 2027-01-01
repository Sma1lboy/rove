import { type SystemFacts, gitInstall, gitInstallAdvice } from "@sma1lboy/rove-core/lib/node/process/git-install.ts"
import { expect, it } from "vitest"

const linux = (osRelease: string, programs: string[], over: Partial<SystemFacts> & { files?: string[] } = {}) =>
  ({
    platform: "linux",
    root: false,
    osRelease,
    has: (program) => programs.includes(program),
    exists: (path) => over.files?.includes(path) === true,
    ...over,
  }) satisfies SystemFacts

it.each([
  [
    "Ubuntu",
    linux("ID=ubuntu\nID_LIKE=debian", ["apt-get", "sudo"]),
    "sudo apt-get update; sudo apt-get install -y git",
  ],
  ["a container as root", linux("ID=debian", ["apt-get"], { root: true }), "apt-get update; apt-get install -y git"],
  ["Debian without sudo", linux("ID=debian", ["apt-get"]), "su - -c 'apt-get update; apt-get install -y git'"],
  ["Fedora that also has apt", linux("ID=fedora", ["apt-get", "dnf", "sudo"]), "sudo dnf install -y git"],
  ["Rocky", linux('ID="rocky"\nID_LIKE="rhel centos fedora"', ["dnf", "sudo"]), "sudo dnf install -y git"],
  [
    "openSUSE",
    linux('ID="opensuse-leap"\nID_LIKE="suse opensuse"', ["zypper", "sudo"]),
    "sudo zypper --non-interactive install git",
  ],
  ["Alpine with doas", linux("ID=alpine", ["apk", "doas"]), "doas apk add git"],
  [
    "Arch",
    linux("ID=arch", ["pacman", "sudo"], { files: ["/var/lib/pacman/sync/core.db"] }),
    "sudo pacman -S --needed --noconfirm git",
  ],
  ["Arch that never synced", linux("ID=arch", ["pacman"], { root: true }), "pacman -Syu --needed --noconfirm git"],
  ["a system without os-release", linux("", ["dnf", "sudo"]), "sudo dnf install -y git"],
])("%s gets its exact command", (_name, facts, command) => {
  expect(gitInstall(facts)).toEqual({ command })
  expect(gitInstallAdvice(facts)).toBe(command)
})

it("systems that must not be changed by a plain install are told what to do instead", () => {
  const silverblue = linux("ID=fedora", ["dnf", "rpm-ostree", "sudo"], { files: ["/run/ostree-booted"] })
  expect(gitInstall(silverblue)).toEqual({ system: "immutable", command: "sudo rpm-ostree install git" })
  expect(gitInstallAdvice(silverblue)).toContain("restart")
  expect(gitInstall(linux("ID=steamos\nID_LIKE=arch", ["pacman", "sudo"]))).toEqual({ system: "immutable" })
  expect(gitInstall(linux("ID=nixos", ["sudo"]))).toEqual({ system: "nixos" })
  expect(gitInstallAdvice(linux("ID=nixos", []))).toContain("environment.systemPackages")
  expect(gitInstall(linux("ID=void", ["xbps-install"]))).toEqual({ system: "unknown" })
})
