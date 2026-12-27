package artifacts

import (
	"strings"
	"unicode/utf8"

	"golang.org/x/text/encoding"
	"golang.org/x/text/encoding/charmap"
	"golang.org/x/text/encoding/japanese"
	"golang.org/x/text/encoding/korean"
	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/encoding/traditionalchinese"
	"golang.org/x/text/encoding/unicode"
	"golang.org/x/text/transform"
)

var encodings = []string{
	"utf-8", "gb18030", "big5", "shift_jis", "euc-kr", "windows-1252", "utf-16le", "utf-16be",
}

var encodingNames = map[string]string{
	"utf-8":        "UTF-8",
	"gb18030":      "GBK / GB18030",
	"big5":         "Big5",
	"shift_jis":    "Shift JIS",
	"euc-kr":       "EUC-KR",
	"windows-1252": "Windows-1252",
	"utf-16le":     "UTF-16 LE",
	"utf-16be":     "UTF-16 BE",
}

func decoderFor(name string) encoding.Encoding {
	switch name {
	case "gb18030":
		return simplifiedchinese.GB18030
	case "big5":
		return traditionalchinese.Big5
	case "shift_jis":
		return japanese.ShiftJIS
	case "euc-kr":
		return korean.EUCKR
	case "windows-1252":
		return charmap.Windows1252
	case "utf-16le":
		return unicode.UTF16(unicode.LittleEndian, unicode.IgnoreBOM)
	case "utf-16be":
		return unicode.UTF16(unicode.BigEndian, unicode.IgnoreBOM)
	}
	return nil
}

// trimCut drops a last rune that a partial read cut in half.
func trimCut(b []byte) []byte {
	for i := 1; i <= 3 && i <= len(b); i++ {
		if utf8.RuneStart(b[len(b)-i]) {
			if !utf8.FullRune(b[len(b)-i:]) {
				return b[:len(b)-i]
			}
			break
		}
	}
	return b
}

func fitsEncoding(bytes []byte, name string) bool {
	if name == "utf-8" {
		return utf8.Valid(trimCut(bytes))
	}
	dec := decoderFor(name)
	if dec == nil {
		return false
	}
	out, _, err := transform.Bytes(dec.NewDecoder(), bytes)
	if err != nil {
		return false
	}
	// The decoders replace what they cannot read instead of failing; a cut last
	// character is not a misfit.
	at := strings.IndexRune(string(out), utf8.RuneError)
	return at < 0 || at >= len(out)-utf8.RuneLen(utf8.RuneError)
}

func pairedShare(bytes []byte) float64 {
	sample := bytes
	if len(sample) > 256*1024 {
		sample = sample[:256*1024]
	}
	high, paired := 0, 0
	for i := 0; i < len(sample); i++ {
		if sample[i] < 0x80 {
			continue
		}
		run := 1
		for i+run < len(sample) && sample[i+run] >= 0x80 {
			run++
		}
		high += run
		if run > 1 {
			paired += run
		}
		i += run - 1
	}
	if high == 0 {
		return 1
	}
	return float64(paired) / float64(high)
}

func guessEncoding(bytes []byte) string {
	if len(bytes) >= 2 {
		if bytes[0] == 0xff && bytes[1] == 0xfe {
			return "utf-16le"
		}
		if bytes[0] == 0xfe && bytes[1] == 0xff {
			return "utf-16be"
		}
	}
	if fitsEncoding(bytes, "utf-8") {
		return "utf-8"
	}
	if pairedShare(bytes) > 0.6 && fitsEncoding(bytes, "gb18030") {
		return "gb18030"
	}
	return "windows-1252"
}

func decodeBytes(bytes []byte, asked string) (text string, enc string) {
	enc = asked
	if enc == "" || enc == "auto" {
		enc = guessEncoding(bytes)
	}
	if enc == "utf-8" {
		text = strings.ToValidUTF8(string(bytes), "\uFFFD")
	} else if dec := decoderFor(enc); dec != nil {
		out, _, err := transform.Bytes(dec.NewDecoder(), bytes)
		if err != nil {
			text = strings.ToValidUTF8(string(bytes), "\uFFFD")
		} else {
			text = string(out)
		}
	} else {
		text = strings.ToValidUTF8(string(bytes), "\uFFFD")
		enc = "utf-8"
	}
	return strings.TrimPrefix(text, "\ufeff"), enc
}
