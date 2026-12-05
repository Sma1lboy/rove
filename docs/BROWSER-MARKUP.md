# Mark up a page

Annotate a screenshot of the side-panel browser and attach it to your session prompt so the agent sees what you are pointing at.

![Side-panel browser in markup mode with a box and text annotation drawn over a local page and the Pen, Box, Text, and Add to chat toolbar at the bottom](assets/clients/browser-markup.png)

1. Load the page in the Browser.
2. Click the pencil button (**Mark up this page**).
3. Draw with **Pen**, **Box**, or **Text**.
4. Click **Add to chat**.

The screenshot lands in the session's prompt, unsent, so you can type a note beside it. A regular browser asks for screen-share permission first; Rove Desktop does not.

## Pick an element

Click the pointer button (**Pick an element to add to chat**), then hover the page: the element under the cursor gets a box with its tag, size, and React component name. Click it to send the agent:

- the page URL, a CSS selector, the tag with its id, role, aria-label, and class
- the nearest React component and, on a React 18 dev build, its source file and line
- the element's text and a screenshot cropped around it

Press Esc, or click the button again, to stop without picking. Picking works in Rove Desktop and on pages opened through Rove's proxy. In a regular browser, a page from another site can't be picked, and Rove says so.
