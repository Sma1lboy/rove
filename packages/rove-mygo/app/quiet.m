//go:build automation

#import <AppKit/AppKit.h>
#import <objc/runtime.h>
#include "quiet.h"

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
  NSPasteboard* own = [NSPasteboard pasteboardWithName:[NSString stringWithFormat:@"rove-mygo-%d", getpid()]];
  replace(object_getClass(NSPasteboard.class), @selector(generalPasteboard), ^NSPasteboard*(id type) {
    return own;
  });
}
