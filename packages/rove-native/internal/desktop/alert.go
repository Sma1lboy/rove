package desktop

import (
	"log"
	"os"

	"github.com/egoist/mygo"
)

func NoFocus() bool { return os.Getenv("ROVE_NATIVE_NO_FOCUS") == "1" }

func Alert(opts mygo.MessageOptions) int {
	if NoFocus() {
		log.Printf("dialog (not shown, no-focus): %s | %s | %v", opts.Message, opts.Detail, opts.Buttons)
		return opts.CancelButton
	}
	if opts.Title == "" {
		opts.Title = AppName
	}
	result, err := mygo.Dialog.Message(opts)
	if err != nil {
		log.Printf("dialog: %v", err)
		return opts.CancelButton
	}
	return result.Button
}
