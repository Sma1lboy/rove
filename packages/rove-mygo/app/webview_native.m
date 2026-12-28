#include "webview_native.h"

#import <AppKit/AppKit.h>

// A turn of the wheel a page had no use for, as the event MyGo's own view reads.
@interface WheelUp : NSObject
@property(nonatomic) NSPoint locationInWindow;
@property(nonatomic) CGFloat scrollingDeltaX, scrollingDeltaY;
@property(nonatomic) BOOL hasPreciseScrollingDeltas;
@property(nonatomic) NSInteger phase, momentumPhase;
@property(nonatomic) NSUInteger modifierFlags;
@end

@implementation WheelUp
@end

void webWheelUp(void* view, void* window, double dx, double dy) {
  NSView* clip = ((__bridge NSView*)view).superview.superview;
  if (!clip.window) return;
  WheelUp* turn = [WheelUp new];
  NSRect shown = [clip convertRect:clip.bounds toView:nil];
  turn.locationInWindow = NSMakePoint(NSMidX(shown), NSMidY(shown));
  turn.scrollingDeltaX = -dx;
  turn.scrollingDeltaY = -dy;
  turn.hasPreciseScrollingDeltas = YES;
  for (NSView* v in ((__bridge NSWindow*)window).contentView.subviews)
    if ([v isKindOfClass:NSClassFromString(@"MyGoSurfaceView")]) [v scrollWheel:(NSEvent*)turn];
}
