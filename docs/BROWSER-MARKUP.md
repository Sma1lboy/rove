# Mark up a page

Annotate a screenshot of the side-panel browser and attach it to your session prompt so the agent sees what you are pointing at.

![Side-panel browser in markup mode with a box and text annotation drawn over a local page and the Pen, Box, Text, and Add to chat toolbar at the bottom](assets/clients/browser-markup.png)

1. Load the page in the Browser.
2. Click the pencil button (**Mark up this page**).
3. Draw with **Pen**, **Box**, or **Text**.
4. Click **Add to chat**.

The screenshot lands in the session's prompt, unsent, so you can type a note beside it. In the Chat view it is an attachment above the message box, like a picture you paste. A regular browser asks for screen-share permission first; Rove Desktop does not.

## Scroll while you mark

- **Mouse or trackpad:** the wheel, a two-finger swipe, the page keys (Page Up, Page Down, Space, the arrows) and the scrollbar all scroll. Dragging with the left button draws.
- **Phone:** two fingers scroll, one finger draws.

A mark stays on what you drew it over. It scrolls with the page, with a box that scrolls by itself, or stays put with a fixed header. If the page reloads, its marks come back; on another address they are gone.

**Add to chat** sends what you see now. Marks you have scrolled away from are not dropped: Rove scrolls to each one, adds a picture of it, and returns the page to where it was. Marks that fit on one screen share a picture. If a mark can't be shown, because what you marked is hidden now, Rove tells you how many are missing.

Limits:

- In a regular browser, Rove can't scroll a page from another site, or a local page it opens without its proxy, while you mark it. It says so when you try. Stop marking, scroll, then mark it up again.
- Marks over an embedded frame, or over a canvas that moves its own drawing (a map, a slide deck), stay with the frame or canvas, not with what moves inside it.

## Pick an element

Click the pointer button (**Pick an element to add to chat**), then hover the page: the element under the cursor gets a box with its tag, size, and React component name. Click it to send the agent:

- the page URL, a CSS selector, the tag with its id, role, aria-label, and class
- the nearest React component and, on a React 18 dev build, its source file and line
- the element's text and a screenshot cropped around it

Press Esc, or click the button again, to stop without picking. Picking works in Rove Desktop and on pages opened through Rove's proxy. In a regular browser, a page from another site can't be picked, and Rove says so.
