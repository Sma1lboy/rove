#include "webview_native.h"

#import <AppKit/AppKit.h>
#import <objc/runtime.h>
#include "_cgo_export.h"

// MyGo tells of a page that was loaded. A tab also has to follow
// history.pushState and know whether it can go back, which WebKit tells
// through key-value observing. WebKit is not linked: an app that shows no page
// never loads it.
static NSArray* watched(void) {
  return @[ @"URL", @"title", @"loading", @"canGoBack", @"canGoForward" ];
}

@interface WebWatch : NSObject
@property(nonatomic) int page;
@property(nonatomic) BOOL due;
@end

@implementation WebWatch
- (void)observeValueForKeyPath:(NSString*)key ofObject:(id)view change:(NSDictionary*)change context:(void*)context {
  if (self.due) return;
  self.due = YES;
  __weak id weakView = view;
  dispatch_async(dispatch_get_main_queue(), ^{
    self.due = NO;
    id v = weakView;
    if (!v || !objc_getAssociatedObject(v, (void*)webWatch)) return;
    NSString* title = [v valueForKey:@"title"] ?: @"";
    NSString* url = [[v valueForKey:@"URL"] absoluteString] ?: @"";
    webState(self.page, (char*)url.UTF8String, (char*)title.UTF8String, [[v valueForKey:@"loading"] boolValue],
             [[v valueForKey:@"canGoBack"] boolValue], [[v valueForKey:@"canGoForward"] boolValue]);
  });
}
@end

void webWatch(void* view, int page) {
  id v = (__bridge id)view;
  WebWatch* watch = [WebWatch new];
  watch.page = page;
  objc_setAssociatedObject(v, (void*)webWatch, watch, OBJC_ASSOCIATION_RETAIN);
  for (NSString* key in watched()) [v addObserver:watch forKeyPath:key options:0 context:NULL];
}

// Says again how the page is, for a page that took an address it did not open.
void webRetell(void* view) {
  id v = (__bridge id)view;
  [(WebWatch*)objc_getAssociatedObject(v, (void*)webWatch) observeValueForKeyPath:nil ofObject:v change:nil context:NULL];
}

void webUnwatch(void* view) {
  id v = (__bridge id)view;
  WebWatch* watch = objc_getAssociatedObject(v, (void*)webWatch);
  if (!watch) return;
  for (NSString* key in watched()) [v removeObserver:watch forKeyPath:key];
  objc_setAssociatedObject(v, (void*)webWatch, nil, OBJC_ASSOCIATION_RETAIN);
}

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
