//go:build automation

#import <AppKit/AppKit.h>
#include "attachments_check.h"

// A drag as AppKit would hand it to the window, on a pasteboard of its own:
// no pointer moves, and nothing of the person's is read or written.
@interface CheckDrag : NSObject
@property(nonatomic, strong) NSPasteboard* draggingPasteboard;
@property(nonatomic) NSPoint draggingLocation;
@property(nonatomic, weak) NSWindow* draggingDestinationWindow;
@end

@implementation CheckDrag
- (NSDragOperation)draggingSourceOperationMask {
  return NSDragOperationCopy;
}
- (id)draggingSource {
  return nil;
}
- (NSInteger)draggingSequenceNumber {
  return 1;
}
@end

static NSArray* urlsOf(const char* paths) {
  NSMutableArray* urls = [NSMutableArray array];
  for (NSString* path in [@(paths) componentsSeparatedByString:@"\n"])
    if (path.length) [urls addObject:[NSURL fileURLWithPath:path]];
  return urls;
}

// Files as a copy or a drag in Finder puts them on a pasteboard.
static NSMutableArray* itemsOf(const char* paths) {
  NSMutableArray* items = [NSMutableArray array];
  for (NSURL* url in urlsOf(paths)) {
    NSPasteboardItem* item = [NSPasteboardItem new];
    [item setData:[url.absoluteString dataUsingEncoding:NSUTF8StringEncoding] forType:NSPasteboardTypeFileURL];
    [item setString:url.lastPathComponent forType:NSPasteboardTypeString];
    [items addObject:item];
  }
  return items;
}

static NSView* dropView(NSView* view) {
  if ([NSStringFromClass(view.class) isEqualToString:@"MyGoSurfaceView"]) return view;
  for (NSView* child in view.subviews) {
    NSView* found = dropView(child);
    if (found) return found;
  }
  return nil;
}

// phase: 0 enters, 1 moves, 2 leaves, 3 drops
void checkDrag(void* handle, int phase, double x, double y, const char* paths) {
  static CheckDrag* drag;
  NSWindow* window = (__bridge NSWindow*)handle;
  NSView* view = dropView(window.contentView);
  if (!view) return;
  if (!drag) {
    drag = [CheckDrag new];
    // The quiet app's pasteboard class, in this process: a session with no
    // desktop has no pasteboard server.
    drag.draggingPasteboard = [NSClassFromString(@"QuietPasteboard") new];
  }
  drag.draggingDestinationWindow = window;
  drag.draggingLocation = [view convertPoint:NSMakePoint(x, view.isFlipped ? y : view.bounds.size.height - y)
                                      toView:nil];
  [drag.draggingPasteboard clearContents];
  [drag.draggingPasteboard writeObjects:itemsOf(paths)];
  id<NSDraggingDestination> to = (id)view;
  id info = drag;
  if (phase == 0) [to draggingEntered:info];
  if (phase == 1) [to draggingUpdated:info];
  if (phase == 2) [to draggingExited:info];
  if (phase == 3 && [to prepareForDragOperation:info] && [to performDragOperation:info]) [to concludeDragOperation:info];
}

// Only for a quiet app, whose general pasteboard is its own.
int checkCopy(const char* paths, const void* png, long n, const char* text, const char* html) {
  if (!getenv("ROVE_MYGO_QUIET")) return 0;
  NSPasteboard* board = NSPasteboard.generalPasteboard;
  NSMutableArray* items = itemsOf(paths);
  NSPasteboardItem* rest = [NSPasteboardItem new];
  if (n) [rest setData:[NSData dataWithBytes:png length:n] forType:NSPasteboardTypePNG];
  if (*text) [rest setString:@(text) forType:NSPasteboardTypeString];
  if (*html) [rest setString:@(html) forType:NSPasteboardTypeHTML];
  if (rest.types.count) [items addObject:rest];
  [board clearContents];
  [board writeObjects:items];
  return 1;
}
