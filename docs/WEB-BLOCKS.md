# Session blocks

On a computer, a session in the web client or Rove Desktop is made of blocks. Each block has its own row of tabs, so you can keep the chat, a terminal, the diff and your dev server on screen at once.

![A session split into three blocks: the chat on the left, Files at the top right, and a terminal below it](assets/clients/web-blocks.png)

A new session has one block, with the chat in it.

## Open a second block

Click **Files**, **Diff**, **Context** or **Browser** at the top right of the chat. It opens in a block of its own on the right, and the chat stays where it was. Web pages share one block.

Click the icon again to close it. If another tab hides it, the first click brings it to the front.

## Move, split and resize

| To | Do this |
|---|---|
| Move a tab | Drag it onto another block's tabs |
| Split a block | Drag a tab onto that block's edge |
| Span the whole session | Drag a tab onto the outer edge |
| Split without dragging | Right-click a tab, then **Split right** or **Split down** |
| Resize | Drag the line between two blocks |
| Make two blocks equal | Double-click that line |
| Show one block only | **⋯** → **Maximize this block** |
| Close a block | **⋯** → **Close this block** |

On a touch screen, press and hold a tab before you drag it. **Restore layout** in **⋯** undoes **Maximize this block**. Closing a block's last tab gives its room to the blocks beside it.

## Add a tab

**+** adds a tab to the block it is in: a web page, a terminal, or another conversation with the engine. In a bot's chat **+** opens a web page straight away.

## What the agent opens

A page or file the agent opens goes to a block on the right. Your keyboard stays where it was.

- Already open behind another tab: that tab comes to the front.
- You closed it: it stays closed. A dot on its icon says there is something new.

## Good to know

- Each session keeps its own blocks, also after a reload.
- A narrow window shows one block with every tab. A phone shows [one view at a time](WEB-PHONE-LAYOUT.md).
- In a narrow block, the icons that do not fit are under **⋯**.
- **Split terminal right** and **Split terminal down** in a terminal tab's menu do something else: they divide that one terminal into panes, which the TUI shows too.

## See also

- [Chat view](WEB-CHAT.md)
- [Side-panel browser](BROWSER.md)
- [Diff review](REVIEW.md)
