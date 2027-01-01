#import <AppKit/AppKit.h>

#include "_cgo_export.h"
#include "history_travel.h"

void watchTravel(void) {
  [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskOtherMouseUp | NSEventMaskSwipe
                                        handler:^NSEvent*(NSEvent* event) {
                                          if (event.type == NSEventTypeSwipe) {
                                            if (event.deltaX != 0) travel(event.deltaX > 0 ? -1 : 1);
                                          } else if (event.buttonNumber == 3 || event.buttonNumber == 4) {
                                            travel(event.buttonNumber == 3 ? -1 : 1);
                                          }
                                          return event;
                                        }];
}

void postMouseButton(int button) {
  dispatch_async(dispatch_get_main_queue(), ^{
    CGEventRef made = CGEventCreateMouseEvent(NULL, kCGEventOtherMouseUp, CGPointZero, (CGMouseButton)button);
    [NSApp sendEvent:[NSEvent eventWithCGEvent:made]];
    CFRelease(made);
  });
}
