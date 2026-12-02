/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { SectionHeader, SidebarBrandHeader } from "../../src/tui-react/panes/sidebar/chrome"
import { renderComponent } from "./harness"

function lineOf(frame: string, needle: string): number {
  return frame.split("\n").findIndex((line) => line.includes(needle))
}

test("no update chip when there is nothing to update to", async () => {
  const { frame } = await renderComponent(
    <SidebarBrandHeader focused={false} status={{ label: "Inbox 0", emphasize: false }} update={null} />,
    { width: 30, height: 3 },
  )
  expect(await frame()).not.toContain("↑")
})

test("clicking the chip opens the update surface", async () => {
  let calls = 0
  const { frame, mockMouse } = await renderComponent(
    <SidebarBrandHeader
      focused={false}
      status={{ label: "Inbox 0", emphasize: false }}
      update={{ label: "↑ 0.9.99" }}
      onUpdateClick={() => calls++}
    />,
    { width: 30, height: 3 },
  )
  const text = await frame()
  const row = lineOf(text, "0.9.99")

  await mockMouse.click(text.split("\n")[row].indexOf("0.9.99"), row)
  expect(calls).toBe(1)
})

test("narrow sidebar drops the update chip onto a second right-aligned line without overflowing", async () => {
  let calls = 0
  const { frame, mockMouse } = await renderComponent(
    <box flexDirection="row" width={36} height={4}>
      <box width={23} flexShrink={0}>
        <SidebarBrandHeader
          focused={false}
          width={23}
          status={{ label: "inbox 0", emphasize: false }}
          update={{ label: "↑ 0.9.310" }}
          onUpdateClick={() => calls++}
        />
      </box>
      <text wrapMode="none">│Live process</text>
    </box>,
    { width: 36, height: 4 },
  )
  const text = await frame()
  const lines = text.split("\n")
  expect(lines[0]).toContain("[ rove ]")
  expect(lines[0]).toContain("inbox 0 │Live process")
  expect(lines[1]).toContain("↑ 0.9.310 ")
  expect(lines[1]?.slice(23).trim()).toBe("")

  await mockMouse.click(lines[1].indexOf("0.9.310"), 1)
  expect(calls).toBe(1)
})

test("long prerelease update chip truncates inside the sidebar width", async () => {
  const { frame } = await renderComponent(
    <SidebarBrandHeader
      focused={false}
      width={23}
      status={{ label: "inbox 0", emphasize: false }}
      update={{ label: "↑ 0.9.311-nightly.20261201" }}
    />,
    { width: 23, height: 4 },
  )
  const lines = (await frame()).split("\n")
  expect(lines[1]).toContain("↑ 0.9.311-nightly.20…")
  expect(lines[1]?.endsWith(" ")).toBe(true)
})

test("long project section header truncates with an ellipsis instead of eating the right padding", async () => {
  const { frame } = await renderComponent(
    <SectionHeader label="autodirector-workspace" width={23} collapsed={false} />,
    { width: 23, height: 2 },
  )
  const line = (await frame()).split("\n")[0] ?? ""
  expect(line).toContain("…")
  expect(line.endsWith(" ")).toBe(true)
})
