//go:build automation

#import <AppKit/AppKit.h>
#import <objc/runtime.h>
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
    [window orderFrontRegardless];
  });
  QuietPasteboard* own = [QuietPasteboard new];
  own.pasteboardItems = @[];
  replace(object_getClass(NSPasteboard.class), @selector(generalPasteboard), ^id(id type) {
    return own;
  });
}
