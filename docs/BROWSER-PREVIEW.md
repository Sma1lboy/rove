# Preview files

Open a file from **Files** to render it in the panel. `[ preview ]` / `[ source ]` switches between the rendered file and its text.

![Files side panel rendering a Markdown file with the preview and source toggle beside the session](assets/clients/browser-preview.png)

A file opened with `rove api panel-show --view files --path <file>` is read again each time it changes on disk, so a report an agent keeps rewriting stays current. An HTML or SVG file you opened yourself is read again while its session is working. The page keeps its scroll position, also when you reload Rove, as do rendered Markdown, source text and the list in **Files** with its open folders; anything you clicked or typed in it starts over.

Previewed: Markdown, HTML, SVG, images, PDF. Files over 5 MB are not previewed.

HTML pages and SVGs with scripts work as they would in a browser: buttons, tabs, sorting and charts run. CSS, JavaScript, images and fonts next to the page load by relative path. The preview has no network access, so a library from a CDN does not load; put the file next to the page or inline it. JavaScript modules that import other files do not load either. A line above the page names what could not be loaded.

A previewed page cannot read Rove's cookies, storage or page, call Rove, open windows or download files. In a browser without Trusted Types (Safari before 26, Firefox before 148), or through a relay that does not serve the preview frame yet, scripts stay off and the preview says so.
