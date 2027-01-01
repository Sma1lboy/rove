# Preview files

Open a file from **Files** to see it drawn in the panel, under a bar with its name. **Source** opens its text, where you can [edit it](WEB-FILES-EDIT.md), and **Preview** goes back. JSON opens as text, with its tree under **Preview**.

An HTML file opened from **Files**, a search result or a `file:line` link is its code. **Preview** opens the page in a tab of its own, and so does a link in a chat or an agent that shows you the file. There the pencil [marks the page up](BROWSER-MARKUP.md), and **⋯ → Source** goes to the code. On a phone both are under **More**, and the pencil is at the bottom right.

![Files side panel rendering a Markdown file with the preview and source toggle beside the session](assets/clients/browser-preview.png)

A file opened with `rove api panel-show --view files --path <file>` is read again each time it changes on disk, so a report an agent keeps rewriting stays current. `rove api panel-show --view browser --path <file or folder>` does the same for an HTML page, or for a folder with an `index.html`, so an agent needs no server to show plain files. An HTML or SVG file you opened yourself is read again while its session is working. The page keeps its scroll position, also when you reload Rove, as do rendered Markdown, source text and the list in **Files** with its open folders; anything you clicked or typed in it starts over.

Previewed: Markdown, Mermaid (`.mmd`, `.mermaid`), HTML, SVG, images, PDF, tables (`.csv`, `.tsv`), JSON (`.json`, `.jsonc`, `.jsonl`, `.ndjson`, `.geojson`) and Jupyter notebooks (`.ipynb`). Markdown, Mermaid, HTML, SVG, images and PDF are previewed up to 5 MB.

A `mermaid` code block in Markdown or a chat reply, and a `.mmd` file, is drawn as a diagram in your theme's colors. Press it to enlarge it; in chat and Markdown, **Show source** switches to its text. A reply that is still being written shows the text until the block is complete. A diagram that has a mistake, is longer than 50,000 characters, or takes more than 3 seconds stays as text, with the reason; **Retry** draws a slow one again. Through a relay, or in a browser that cannot start a worker, the limit is 10,000 characters and there is no time limit. Links inside a diagram do not open and pictures from other sites do not load.

HTML pages and SVGs with scripts work as they would in a browser: buttons, tabs, sorting and charts run. CSS, JavaScript, images and fonts next to the page load by relative path. The preview has no network access, so a library from a CDN does not load; put the file next to the page or inline it. JavaScript modules that import other files do not load either. A line above the page names what could not be loaded.

A previewed page cannot read Rove's cookies, storage or page, call Rove, open windows or download files. In a browser without Trusted Types (Safari before 26, Firefox before 148) pages and spaces run too, still sandboxed and without network access; only the browser's own check behind Rove's filter of frames and links is missing there. Through a relay that does not serve the current preview frame yet, scripts stay off in such a browser and the preview says so.

## Video and audio

`.mp4`, `.m4v`, `.mov`, `.webm`, `.mp3`, `.m4a`, `.aac`, `.wav`, `.ogg`, `.oga`, `.opus` and `.flac` files play in the panel, at any size. A link to one in a chat reply shows a player above the link, and so does an `https` address that ends in one of these names. Playing and seeking read only the parts they need.

On a phone nothing is downloaded until you press play, and a recording from another site is never fetched before that. Through a relay a file plays while it loads. Recordings may use half of the relay's [daily limit](WEB-SECURITY.md#through-an-encrypted-relay), about 550 MB of files a day across all your browsers, and then stop until 00:00 UTC, so chat and terminals keep working. A large file says how much of the day it uses before it plays. Where that does not work, in the iPhone app or with a relay that is not updated yet, press **Load and play** to download the whole file first, up to 200 MB. Recordings on other sites stay links through a relay. Whether a file plays depends on the browser: one it cannot play offers **Download** instead.

Pictures, recordings and sounds that a Markdown file names show in its preview, whether written as a picture (`![](demo.webm)`) or as a link. A relative path counts from the folder of that Markdown file, on the computer the file is on. The words of a link stay. A changed picture is read again with the text; a recording is read when the preview opens. A picture on another site loads when you press it.

## Tables and JSON

Both are read-only, and both open large files: the first 32 MB show at once, and **Read the rest** reads up to 400 MB.

A **table** scrolls, sorts and filters without cutting rows. Press a column's name to sort by it or to filter it; several filters apply together, and the search box looks in every column. Press a cell to see and copy its whole value. The separator and the text encoding (UTF-8, UTF-16, GBK, Big5, Shift JIS, EUC-KR, Windows-1252) are worked out from the file; the options button changes them, and says whether the first row holds the names.

**JSON** is a tree you fold and unfold. Search moves through the matches and opens what holds them; press a row to see its path and copy its value. JSON Lines shows one entry per line. Comments and trailing commas are accepted. A file that breaks off or has a mistake shows everything before it and names the line and column; in JSON Lines, a broken line is shown in red as it is written.

## Notebooks

A Jupyter notebook shows its cells and the outputs saved in it. Rove never runs the code.

Markdown cells show math, attached images, and images next to the notebook. An image from the web loads only when you press it. Code is coloured in the notebook's language, or in the language a first line such as `%%bash` names. Text, errors with their colours, images, SVG, LaTeX, JSON and tables show below the cell that made them; a very long text output opens in part, with a button for the rest.

HTML and JavaScript outputs run in the same closed-off frame as previewed HTML pages, with the same limits: no network, and nothing of Rove within reach. A chart that carries its library in the notebook works. One that loads it from a CDN does not; if the notebook also saved a picture of the chart, that shows instead. Interactive widgets show their text form, or a line that says they are not shown.

Notebooks open the way tables do: the first 32 MB, then **Read the rest**. A file that breaks off shows the cells before the break and says where it is. The older version 3 format opens too.
