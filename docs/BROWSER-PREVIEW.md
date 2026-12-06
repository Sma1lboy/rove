# Preview files

Open a file from **Files** to render it in the panel. `[ preview ]` / `[ source ]` switches between the rendered file and its text.

![Files side panel rendering a Markdown file with the preview and source toggle beside the session](assets/clients/browser-preview.png)

A file opened with `rove api panel-show --view files --path <file>` is read again each time it changes on disk, so a report an agent keeps rewriting stays current.

Previewed: Markdown, HTML (sandboxed, scripts off), SVG, images, PDF. Files over 5 MB are not previewed.
