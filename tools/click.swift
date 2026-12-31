import CoreGraphics
import Foundation
// click move x y | click x y | double x y | drag x1 y1 x2 y2 | key code
let a = CommandLine.arguments
let src = CGEventSource(stateID: .hidSystemState)
func mouse(_ t: CGEventType, _ p: CGPoint, _ n: Int64 = 1) { let e = CGEvent(mouseEventSource: src, mouseType: t, mouseCursorPosition: p, mouseButton: .left)!; e.setIntegerValueField(.mouseEventClickState, value: n); e.post(tap: .cghidEventTap); usleep(40000) }
func n(_ i: Int) -> CGFloat { CGFloat(Double(a[i])!) }
switch a[1] {
case "move": mouse(.mouseMoved, CGPoint(x: n(2), y: n(3)))
case "click": let p = CGPoint(x: n(2), y: n(3)); mouse(.mouseMoved, p); mouse(.leftMouseDown, p); mouse(.leftMouseUp, p)
case "double": let p = CGPoint(x: n(2), y: n(3)); mouse(.mouseMoved, p); mouse(.leftMouseDown, p); mouse(.leftMouseUp, p); mouse(.leftMouseDown, p, 2); mouse(.leftMouseUp, p, 2)
case "drag":
  let p = CGPoint(x: n(2), y: n(3)), q = CGPoint(x: n(4), y: n(5)); mouse(.mouseMoved, p); mouse(.leftMouseDown, p); usleep(300000)
  for i in 1...60 { let f = CGFloat(i) / 60; mouse(.leftMouseDragged, CGPoint(x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f)) }
  usleep(500000); mouse(.leftMouseUp, q)
case "key": let c = CGKeyCode(Int(a[2])!); CGEvent(keyboardEventSource: src, virtualKey: c, keyDown: true)!.post(tap: .cghidEventTap); usleep(40000); CGEvent(keyboardEventSource: src, virtualKey: c, keyDown: false)!.post(tap: .cghidEventTap)
default: print("?")
}
