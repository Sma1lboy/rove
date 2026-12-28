//go:build automation

#import <AppKit/AppKit.h>
#include "webview_check.h"

// Where the system view shows, from the window's top left, whether it is in the
// window, and how opaque it is. MyGo puts it in a pane inside a clipping view.
void webPlace(void* view, void* window, double out[6]) {
  NSView* web = (__bridge NSView*)view;
  NSView* clip = web.superview.superview;
  NSView* content = ((__bridge NSWindow*)window).contentView;
  NSRect r = [clip convertRect:clip.bounds toView:nil];
  out[0] = r.origin.x;
  out[1] = NSMaxY([content convertRect:content.bounds toView:nil]) - NSMaxY(r);
  out[2] = r.size.width;
  out[3] = r.size.height;
  out[4] = web.window != nil;
  out[5] = clip.alphaValue;
}

void webWheel(void* view, double dy) {
  NSView* web = (__bridge NSView*)view;
  CGEventRef wheel = CGEventCreateScrollWheelEvent(NULL, kCGScrollEventUnitPixel, 1, (int)dy);
  NSRect at = [web convertRect:web.bounds toView:nil];
  // An event of no window says where it is on the screen, which WebKit takes
  // for a place in the window.
  CGEventSetLocation(wheel, CGPointMake(NSMidX(at), NSMaxY(NSScreen.screens.firstObject.frame) - NSMidY(at)));
  [web scrollWheel:[NSEvent eventWithCGEvent:wheel]];
  CFRelease(wheel);
}

void webClick(void* view, double x, double y) {
  NSView* web = (__bridge NSView*)view;
  NSPoint p = [web convertPoint:NSMakePoint(x, y) toView:nil];
  NSTimeInterval now = NSProcessInfo.processInfo.systemUptime;
  for (NSNumber* type in @[ @(NSEventTypeLeftMouseDown), @(NSEventTypeLeftMouseUp) ]) {
    NSEvent* e = [NSEvent mouseEventWithType:type.integerValue location:p modifierFlags:0 timestamp:now
                                windowNumber:web.window.windowNumber context:nil eventNumber:0 clickCount:1 pressure:1];
    if (type.integerValue == NSEventTypeLeftMouseDown) [web mouseDown:e];
    else [web mouseUp:e];
  }
}

// Whether the pointer at this point of the window is a page's.
int webHit(void* window, double x, double y) {
  NSView* content = ((__bridge NSWindow*)window).contentView;
  NSPoint p = NSMakePoint(x, content.isFlipped ? y : NSHeight(content.bounds) - y);
  for (NSView* v = [content hitTest:[content.superview convertPoint:p fromView:content]]; v; v = v.superview)
    if ([v isKindOfClass:NSClassFromString(@"WKWebView")]) return 1;
  return 0;
}
