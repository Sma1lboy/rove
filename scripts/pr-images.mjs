#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync, statSync } from "node:fs"
import { basename, dirname, extname, join, resolve } from "node:path"
import { parseArgs } from "node:util"

const HELP = `node scripts/pr-images.mjs <name> <image...> --checked

Puts pull request images on GitHub without adding them to a branch, and prints Markdown for the description.
Open every image first: no real computer name, account, email, home path or token may show. The repository is
public, and an image cannot be taken back once it is pushed. --checked says you have looked.`

const stop = (why) => {
  console.error(why)
  process.exit(1)
}
const git = (args, input) => execFileSync("git", args, { input, encoding: "utf8" }).trim()

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { checked: { type: "boolean", default: false }, help: { type: "boolean", default: false } },
})
const [name, ...given] = positionals
if (values.help) {
  console.log(HELP)
  process.exit(0)
}
if (!name || given.length === 0) stop(HELP)
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) stop(`"${name}" must be lowercase words joined by hyphens`)

const images = given.map((path) => ({ path: resolve(path), file: basename(path) }))
for (const { path, file } of images) {
  if (!/^\.(png|jpe?g|webp|gif)$/i.test(extname(file))) stop(`${file} is not a png, jpg, webp or gif`)
  if (!/^[\w.-]+$/.test(file)) stop(`rename "${file}": letters, digits, dots, hyphens and underscores only`)
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) stop(`${path} is not there`)
}
if (new Set(images.map(({ file }) => file)).size < images.length) stop("two images have the same file name")
if (!values.checked) stop(`${HELP}\n\nNothing was pushed. Look at:\n${images.map(({ path }) => `  ${path}`).join("\n")}`)

const slug = process.env.ROVE_PR_IMAGES_REPO ?? "Sma1lboy/rove"
const blobs = images.map(({ path, file }) => `100644 blob ${git(["hash-object", "-w", "--no-filters", path])}\t${file}\n`)
const commit = git(["commit-tree", git(["mktree"], blobs.join("")), "-m", `pr images: ${name}`])

const checkout = dirname(git(["rev-parse", "--path-format=absolute", "--git-common-dir"]))
const kept = join(process.env.ROVE_PR_IMAGES_DIR ?? join(dirname(checkout), "rove-pr-images"), `${name}-${commit.slice(0, 12)}`)
mkdirSync(kept, { recursive: true })
for (const { path, file } of images) copyFileSync(path, join(kept, file))

git(["push", "--quiet", "origin", `${commit}:refs/pr-images/${commit}`])
for (const { file } of images)
  console.log(`![${basename(file, extname(file))}](https://raw.githubusercontent.com/${slug}/${commit}/${file})`)
console.error(`kept in ${kept}`)
