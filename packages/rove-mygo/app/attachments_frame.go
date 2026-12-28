package main

var baseTakes bool

func attachFrame() {
	if !baseTakes {
		baseTakes = true
		takeDrops(base)
	}
}
