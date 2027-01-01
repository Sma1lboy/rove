package main

import (
	"fmt"
	"testing"
)

func TestInlinePicturesAreBounded(t *testing.T) {
	for i := range 3 * mostInline {
		src := fmt.Sprintf("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='%d' height='9'/>", i+1)
		if loadImage(src) == nil {
			t.Fatal("not decoded: ", src)
		}
		if len(inline) > mostInline {
			t.Fatal("pictures kept: ", len(inline))
		}
	}
	if len(loaded) != 0 {
		t.Fatal("kept as blob pictures: ", len(loaded))
	}
}
