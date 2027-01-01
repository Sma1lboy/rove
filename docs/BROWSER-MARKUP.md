# Mark up a page

Annotate a screenshot of the side-panel browser and attach it to your session prompt so the agent sees what you are pointing at.

![Side-panel browser in markup mode with a box and text annotation drawn over a local page and the Pen, Box, Text, and Add to chat toolbar at the bottom](assets/clients/browser-markup.png)

1. Load the page in the Browser.
2. Click the pencil button (**Mark up this page**).
3. Draw with **Pen**, **Box**, or **Text**.
4. Click **Add to chat**.

The picture lands in the session's prompt, unsent, so you can type a note beside it. In the Chat view it is an attachment above the message box, like a picture you paste.

## When the browser asks to share the tab

An HTML file you opened in Rove is drawn by Rove too, and the browser asks nothing. If such a page does not answer, Rove takes the picture by sharing the tab, or, where the browser cannot share one (a phone), says that the page can't be marked up here. That is also what you see through a relay that does not serve the current preview frame yet.

On a page that opens through Rove's proxy (`localhost` or your network, seen from another device or address), Rove draws the picture from the page itself. The browser asks nothing, and it works on a phone and over plain `http://` too. Rove Desktop never asks either.

The browser asks to share this tab only when Rove cannot draw what you marked:

- The page is on a public site.
- You opened Rove on the computer it runs on, and the local page has the same name in its address as Rove (both `localhost`, or both `127.0.0.1`). The page then loads directly, and Rove has no script in it.
- Your mark is on something Rove cannot read, or more than a quarter of the picture is: an image, video or embedded page from another site, a 3D scene that has stopped moving, or a closed component.

Your answer is good for five minutes after the last picture. Until then the browser shows its sharing bar; **Stop sharing** there ends it at once. If you refuse, Rove sends the picture it drew, with stripes where something is missing, and says what is not in it. A smaller part that could not be drawn is named the same way, without a question.

Small differences from the screen are normal: a 3D effect is drawn flat and named, controls such as scroll bars look plainer, and an animation is caught a moment later.

## Scroll while you mark

- **Mouse or trackpad:** the wheel, a two-finger swipe, the page keys (Page Up, Page Down, Space, the arrows) and the scrollbar all scroll. Dragging with the left button draws.
- **Phone:** two fingers scroll, one finger draws.

A mark stays on what you drew it over. It scrolls with the page, with a box that scrolls by itself, or stays put with a fixed header. If the page reloads, its marks come back; on another address they are gone.

## What is sent

**Add to chat** sends the part you drew on, not the whole screen: the rows from your first mark to your last with 96px above and below, across the page's width. Where the top or bottom edge would cut through a line of text, it moves in by up to 32px to the gap between lines. A page with no marks is sent whole.

- Marks that fit on one screen share a picture.
- Marks that run longer than a screen become one long picture. Rove scrolls through them and joins the pieces; a header that stays put while the page scrolls is left out unless you marked it, and a small button that stays put appears once, not in every piece. Marks down a box that scrolls by itself give a long picture of that box.
- Marks far apart become separate pictures, without what lies between them.
- A long picture ends at about 2800px and continues in the next one, so the agent can still read small text.

Two pieces are joined only when the rows they share are the same in both. When they are not, because something there keeps moving, a tall panel follows the scroll, or a header that stays put spills text over the rows under it, Rove sends them as separate pictures instead.

Rove scrolls to each mark you have scrolled away from and returns the page to where it was. If a mark can't be shown, because what you marked is hidden now, Rove tells you how many are missing. If no part with a mark can be taken, Rove sends the whole view instead. If the page or the shared screen sends no picture at all, Rove stops after about 8 seconds and says so.

Limits:

- In a regular browser, Rove can't scroll a page from another site, or a local page it opens without its proxy, while you mark it. It says so when you try. Stop marking, scroll, then mark it up again.
- Marks over an embedded frame, or over a canvas that moves its own drawing (a map, a slide deck), stay with the frame or canvas, not with what moves inside it.

## Pick an element

Click the pointer button (**Pick an element to add to chat**), then hover the page: the element under the cursor gets a box with its tag, size, and React component name. Click it to send the agent:

- the page URL, a CSS selector, the tag with its id, role, aria-label, and class
- the nearest React component and, on a React 18 dev build, its source file and line
- the element's text and a screenshot cropped around it

Press Esc, or click the button again, to stop without picking. Picking works in Rove Desktop and on pages opened through Rove's proxy. In a regular browser, a page from another site can't be picked, and Rove says so.
