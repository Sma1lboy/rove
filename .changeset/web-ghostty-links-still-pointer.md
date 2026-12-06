---
"@sma1lboy/rove": patch
---

[web] Links in the Ghostty terminal open on click again when the pointer has been resting on them. Every repaint used to forget the link under the pointer until the mouse moved, so a click after a cursor blink or new output did nothing. The hover line now sits under the right cells when the terminal is not a whole number of cells wide or tall, and text the program already underlines no longer gets a second line.
