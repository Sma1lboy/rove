//go:build automation

#import <AppKit/AppKit.h>
#import <objc/runtime.h>
#include <fcntl.h>
#include <sys/file.h>
#include <time.h>
#include "quiet.h"

@interface QuietPasteboard : NSObject
@property(nonatomic) NSInteger changeCount;
@property(nonatomic, copy) NSArray<NSPasteboardItem*>* pasteboardItems;
@end

@implementation QuietPasteboard
- (NSInteger)clearContents {
  self.pasteboardItems = @[];
  return ++_changeCount;
}
- (NSInteger)prepareForNewContentsWithOptions:(NSUInteger)options {
  return [self clearContents];
}
- (BOOL)writeObjects:(NSArray*)objects {
  self.pasteboardItems = objects;
  return YES;
}
- (NSArray*)types {
  NSMutableOrderedSet* all = [NSMutableOrderedSet orderedSet];
  for (NSPasteboardItem* item in self.pasteboardItems) [all addObjectsFromArray:item.types];
  return all.array;
}
- (NSData*)dataForType:(NSString*)type {
  for (NSPasteboardItem* item in self.pasteboardItems)
    if ([item.types containsObject:type]) return [item dataForType:type];
  return nil;
}
- (NSString*)stringForType:(NSString*)type {
  for (NSPasteboardItem* item in self.pasteboardItems)
    if ([item.types containsObject:type]) return [item stringForType:type];
  return nil;
}
@end

static void replace(Class owner, SEL name, id block) {
  Method method = class_getInstanceMethod(owner, name);
  if (method) method_setImplementation(method, imp_implementationWithBlock(block));
}

static const int SLOTS = 24;
static const CGFloat STEP_X = 3, STEP_Y = 8;

static int freeSlot(void) {
  for (int slot = 0; slot < SLOTS; slot++) {
    int file = open([NSString stringWithFormat:@"/private/tmp/rmg-slot-%d", slot].UTF8String, O_CREAT | O_RDWR | O_CLOEXEC, 0600);
    if (file < 0) continue;
    if (flock(file, LOCK_EX | LOCK_NB) == 0) return slot;
    close(file);
  }
  return SLOTS - 1;
}

static void showCorner(NSWindow* window) {
  static int slot = -1;
  if (slot < 0) slot = freeSlot();
  NSScreen* last = NSScreen.screens.firstObject;
  for (NSScreen* screen in NSScreen.screens)
    if (NSMaxX(screen.frame) > NSMaxX(last.frame)) last = screen;
  window.level = NSStatusWindowLevel;
  window.ignoresMouseEvents = YES;
  window.hasShadow = NO;
  window.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorFullScreenAuxiliary;
  [window setFrameTopLeftPoint:NSMakePoint(NSMaxX(last.frame) - STEP_X * (slot + 1), NSMinY(last.frame) + STEP_Y * (SLOTS - slot))];
}

static NSMutableString* covered;
static double coveredSince = -1;

static double upMS(void) { return clock_gettime_nsec_np(CLOCK_UPTIME_RAW) / 1e6; }

static void watchCovering(void) {
  covered = [NSMutableString new];
  [NSNotificationCenter.defaultCenter addObserverForName:NSWindowDidChangeOcclusionStateNotification
                                                  object:nil
                                                   queue:nil
                                              usingBlock:^(NSNotification* note) {
                                                BOOL shows = ((NSWindow*)note.object).occlusionState & NSWindowOcclusionStateVisible;
                                                @synchronized(covered) {
                                                  if (!shows && coveredSince < 0) coveredSince = upMS();
                                                  if (shows && coveredSince >= 0) {
                                                    [covered appendFormat:@"covered\t%.3f\t%.3f\t\n", coveredSince, upMS()];
                                                    coveredSince = -1;
                                                  }
                                                }
                                              }];
}

char* coveredTimes(void) {
  @synchronized(covered) {
    NSMutableString* times = [covered mutableCopy] ?: [NSMutableString new];
    [covered setString:@""];
    if (coveredSince >= 0) [times appendFormat:@"covered\t%.3f\t%.3f\t\n", coveredSince, upMS()];
    return strdup(times.UTF8String);
  }
}

void stayQuiet(void) {
  if (!getenv("ROVE_MYGO_QUIET")) return;
  replace(NSApplication.class, @selector(activateIgnoringOtherApps:), ^(id app, BOOL force) {
  });
  replace(NSApplication.class, @selector(activate), ^(id app) {
  });
  Method policy = class_getInstanceMethod(NSApplication.class, @selector(setActivationPolicy:));
  BOOL (*set)(id, SEL, NSInteger) = (void*)method_getImplementation(policy);
  method_setImplementation(policy, imp_implementationWithBlock(^BOOL(id app, NSInteger asked) {
                             return set(app, @selector(setActivationPolicy:), NSApplicationActivationPolicyAccessory);
                           }));
  replace(NSWindow.class, @selector(makeKeyAndOrderFront:), ^(NSWindow* window, id sender) {
    showCorner(window);
    [window orderFrontRegardless];
    showCorner(window);
  });
  replace(NSWindow.class, @selector(constrainFrameRect:toScreen:), ^NSRect(NSWindow* window, NSRect frame, NSScreen* screen) {
    return frame;
  });
  watchCovering();
  QuietPasteboard* own = [QuietPasteboard new];
  own.pasteboardItems = @[];
  replace(object_getClass(NSPasteboard.class), @selector(generalPasteboard), ^id(id type) {
    return own;
  });
}
