const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches
for (const y of [0.5, 0.3, 0.7]) {
  for (let el = document.elementFromPoint(innerWidth / 2, innerHeight * y); el; el = el.parentElement) {
    if (el.scrollTop <= 0 || !/auto|scroll/.test(getComputedStyle(el).overflowY)) continue
    el.scrollTo({ top: 0, behavior: reduced ? "instant" : "smooth" })
    return true
  }
}
return false
