package desktop

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"regexp"
	"strings"
	"sync"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

const (
	installURL  = "https://rove.run/install.sh"
	installFail = "Could not download the Rove installer, so nothing was installed. Check your connection, then try again."
)

var ansiRe = regexp.MustCompile(`\x1b\[[0-?]*[ -/]*[@-~]`)

func installCommand() (run, shown string) {
	if own := strings.TrimSpace(os.Getenv("ROVE_DESKTOP_INSTALL_CMD")); own != "" {
		return own, own
	}
	run = fmt.Sprintf(`script=$(curl -fsSL %s) && [ -n "$script" ] || { echo '%s' >&2; exit 1; }; printf '%%s\n' "$script" | sh`, installURL, installFail)
	return run, "curl -fsSL " + installURL + " | sh"
}

func runInstall(run string, output func(string)) (string, error) {
	cmd := bridge.Command(context.Background(), "/bin/sh", "-c", run)
	reader, writer := io.Pipe()
	cmd.Stdout, cmd.Stderr = writer, writer
	if err := cmd.Start(); err != nil {
		return "", errors.New(fmt.Sprintf(i18n.Peek("desktop.installStartFailed"), err))
	}
	var read sync.WaitGroup
	read.Add(1)
	go func() {
		defer read.Done()
		lines := bufio.NewReader(reader)
		for {
			line, err := lines.ReadString('\n')
			if line != "" {
				line = strings.ReplaceAll(ansiRe.ReplaceAllString(line, ""), "\r\n", "\n")
				output(strings.ReplaceAll(line, "\r", "\n"))
			}
			if err != nil {
				return
			}
		}
	}()
	err := cmd.Wait()
	_ = writer.Close()
	read.Wait()
	if err != nil {
		var exit interface{ ExitCode() int }
		if errors.As(err, &exit) {
			err = errors.New(fmt.Sprintf(i18n.Peek("desktop.installExitFailed"), exit.ExitCode()))
		}
		return "", err
	}
	bin, err := FindRove()
	if err != nil {
		return "", errors.New(i18n.Peek("desktop.installNoRove"))
	}
	log.Printf("install: found %s", bin)
	return bin, nil
}
