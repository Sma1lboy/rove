#include "window_drag.h"

#import <AppKit/AppKit.h>
void dragWindow(void* w, int clicks) {
  NSWindow* win = (__bridge NSWindow*)w;
  if (clicks > 1)
    [win performZoom:nil];
  else if (NSApp.currentEvent.type == NSEventTypeLeftMouseDown)
    [win performWindowDragWithEvent:NSApp.currentEvent];
}
