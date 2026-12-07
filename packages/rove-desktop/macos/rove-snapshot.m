// SnapShot helper for Rove Desktop (macOS). Spawned by the app (not through rove-disclaim) so Screen
// Recording and Accessibility are checked against Rove.app.
//
//   rove-snapshot watch <shift|control|option|command> <excludePid> <text 0|1>
//     Polls the modifier pair; on a deliberate press prints one JSON line describing the frontmost
//     window (plus its accessibility text when asked). Exits when the parent goes away.
//   rove-snapshot once <excludePid> <text 0|1>
//     Prints that JSON line for the current frontmost window right away (used by tests and debugging).

#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#include <unistd.h>

static const int MAX_DEPTH = 40;
static const NSUInteger MAX_NODES = 4000;
static const NSUInteger MAX_CHARS = 8000;
static const NSUInteger MAX_VALUE_CHARS = 600;
static const double AX_BUDGET_SECONDS = 3.0;

// Text from these apps is never read; the screenshot still is.
static NSSet<NSString *> *secretApps(void) {
  return [NSSet setWithArray:@[
    @"com.1password.1password", @"com.agilebits.onepassword7", @"com.apple.keychainaccess",
    @"com.apple.Passwords", @"com.bitwarden.desktop", @"in.sinew.Enpass-Desktop",
    @"com.dashlane.dashlanephonefinal", @"com.lastpass.LastPass", @"org.keepassxc.keepassxc",
  ]];
}

static BOOL maskFor(const char *name, CGEventFlags *left, CGEventFlags *right) {
  // Device-dependent left/right bits from IOKit's NX_DEVICE*KEYMASK.
  if (!strcmp(name, "shift")) { *left = 0x2; *right = 0x4; return YES; }
  if (!strcmp(name, "control")) { *left = 0x1; *right = 0x2000; return YES; }
  if (!strcmp(name, "option")) { *left = 0x20; *right = 0x40; return YES; }
  if (!strcmp(name, "command")) { *left = 0x8; *right = 0x10; return YES; }
  return NO;
}

static NSString *copyString(AXUIElementRef el, CFStringRef attr) {
  CFTypeRef value = NULL;
  if (AXUIElementCopyAttributeValue(el, attr, &value) != kAXErrorSuccess || !value) return nil;
  NSString *out = nil;
  if (CFGetTypeID(value) == CFStringGetTypeID()) out = [(__bridge NSString *)value copy];
  CFRelease(value);
  if (out.length > MAX_VALUE_CHARS) out = [[out substringToIndex:MAX_VALUE_CHARS] stringByAppendingString:@"…"];
  return [out stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
}

typedef struct {
  NSMutableString *text;
  NSUInteger nodes;
  BOOL truncated;
  CFAbsoluteTime deadline;
} Walk;

static void walk(AXUIElementRef el, int depth, Walk *w) {
  if (w->truncated || depth > MAX_DEPTH) return;
  if (w->nodes >= MAX_NODES || w->text.length >= MAX_CHARS ||
      CFAbsoluteTimeGetCurrent() > w->deadline) {
    w->truncated = YES;
    return;
  }
  w->nodes++;
  NSString *role = copyString(el, kAXRoleAttribute) ?: @"";
  NSString *subrole = copyString(el, kAXSubroleAttribute) ?: @"";
  if ([role isEqualToString:@"AXSecureTextField"] || [subrole isEqualToString:@"AXSecureTextField"]) return;

  NSMutableArray<NSString *> *parts = [NSMutableArray array];
  for (NSString *s in @[
         copyString(el, kAXTitleAttribute) ?: @"", copyString(el, kAXValueAttribute) ?: @"",
         copyString(el, kAXDescriptionAttribute) ?: @""
       ]) {
    if (s.length && ![parts containsObject:s]) [parts addObject:s];
  }
  if (parts.count) {
    NSString *kind = [role hasPrefix:@"AX"] ? [role substringFromIndex:2] : role;
    NSString *line = [[parts componentsJoinedByString:@" — "] stringByReplacingOccurrencesOfString:@"\n" withString:@" "];
    [w->text appendFormat:@"%@%@: %@\n", [@"" stringByPaddingToLength:MIN(depth, 12) * 2 withString:@" " startingAtIndex:0], kind, line];
  }

  CFTypeRef kids = NULL;
  if (AXUIElementCopyAttributeValue(el, kAXChildrenAttribute, &kids) != kAXErrorSuccess || !kids) return;
  if (CFGetTypeID(kids) == CFArrayGetTypeID()) {
    CFArrayRef arr = (CFArrayRef)kids;
    for (CFIndex i = 0; i < CFArrayGetCount(arr) && !w->truncated; i++) {
      walk((AXUIElementRef)CFArrayGetValueAtIndex(arr, i), depth + 1, w);
    }
  }
  CFRelease(kids);
}

static NSDictionary *accessibleText(pid_t pid) {
  if (!AXIsProcessTrusted()) return @{@"textError" : @"accessibility"};
  AXUIElementRef app = AXUIElementCreateApplication(pid);
  AXUIElementSetMessagingTimeout(app, 0.5f);
  CFTypeRef win = NULL;
  if (AXUIElementCopyAttributeValue(app, kAXFocusedWindowAttribute, &win) != kAXErrorSuccess || !win) {
    AXUIElementCopyAttributeValue(app, kAXMainWindowAttribute, &win);
  }
  CFRelease(app);
  if (!win) return @{};
  Walk w = {[NSMutableString string], 0, NO, CFAbsoluteTimeGetCurrent() + AX_BUDGET_SECONDS};
  walk((AXUIElementRef)win, 0, &w);
  CFRelease(win);
  NSString *text = w.text.length > MAX_CHARS ? [w.text substringToIndex:MAX_CHARS] : w.text;
  return text.length ? @{@"text" : text, @"textTruncated" : @(w.truncated)} : @{};
}

static NSDictionary *frontWindow(pid_t exclude, BOOL withText) {
  NSRunningApplication *app = NSWorkspace.sharedWorkspace.frontmostApplication;
  if (!app) return @{@"skip" : @"none"};
  pid_t pid = app.processIdentifier;
  if (pid == exclude) return @{@"skip" : @"self"};
  CFArrayRef list =
      CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID);
  NSDictionary *found = nil;
  for (NSDictionary *w in (__bridge NSArray *)list) {
    if ([w[(id)kCGWindowOwnerPID] intValue] != pid || [w[(id)kCGWindowLayer] intValue] != 0) continue;
    if ([w[(id)kCGWindowAlpha] doubleValue] <= 0) continue;
    CGRect b;
    if (!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)w[(id)kCGWindowBounds], &b)) continue;
    // Skip the small "Window" indicator macOS adds to an app whose window is being screen-shared.
    if (b.size.width < 100 && b.size.height < 30) continue;
    found = w;
    break;
  }
  if (list) CFRelease(list);
  if (!found) return @{@"skip" : @"nowindow", @"app" : app.localizedName ?: @""};
  CGRect b;
  CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)found[(id)kCGWindowBounds], &b);
  NSMutableDictionary *out = [@{
    @"windowId" : found[(id)kCGWindowNumber],
    @"pid" : @(pid),
    @"app" : app.localizedName ?: @"",
    @"bundleId" : app.bundleIdentifier ?: @"",
    @"title" : found[(id)kCGWindowName] ?: @"",
    @"bounds" : @{@"x" : @(b.origin.x), @"y" : @(b.origin.y), @"width" : @(b.size.width), @"height" : @(b.size.height)},
  } mutableCopy];
  if (withText) {
    if ([secretApps() containsObject:app.bundleIdentifier ?: @""]) out[@"textError"] = @"private";
    else [out addEntriesFromDictionary:accessibleText(pid)];
  }
  return out;
}

static void emit(NSDictionary *obj) {
  NSData *json = [NSJSONSerialization dataWithJSONObject:obj options:0 error:nil];
  if (!json) return;
  fwrite(json.bytes, 1, json.length, stdout);
  fputc('\n', stdout);
  fflush(stdout);
}

int main(int argc, const char *argv[]) {
  @autoreleasepool {
    if (argc == 4 && !strcmp(argv[1], "once")) {
      emit(frontWindow(atoi(argv[2]), atoi(argv[3]) == 1));
      return 0;
    }
    CGEventFlags left = 0, right = 0;
    if (argc != 5 || strcmp(argv[1], "watch") || !maskFor(argv[2], &left, &right)) {
      fprintf(stderr, "usage: rove-snapshot watch <shift|control|option|command> <excludePid> <0|1>\n"
                      "       rove-snapshot once <excludePid> <0|1>\n");
      return 2;
    }
    pid_t exclude = atoi(argv[3]);
    BOOL withText = atoi(argv[4]) == 1;
    const CGEventFlags both = left | right;
    const CGEventSourceStateID src = kCGEventSourceStateCombinedSessionState;
    BOOL active = NO;
    // A key typed since the pair was last fully up means the overlap came from typing (rolled Shifts
    // on consecutive capitals), not a deliberate press. Same guard as t3code's poller.
    uint32_t idleKeyDowns = CGEventSourceCounterForEventType(src, kCGEventKeyDown);
    emit(@{@"ready" : @YES});
    while (getppid() != 1) {
      @autoreleasepool {
        CGEventFlags flags = CGEventSourceFlagsState(src);
        BOOL pressed = (flags & both) == both;
        if (pressed && !active && CGEventSourceCounterForEventType(src, kCGEventKeyDown) == idleKeyDowns) {
          emit(frontWindow(exclude, withText));
        }
        active = pressed;
        if ((flags & both) == 0) idleKeyDowns = CGEventSourceCounterForEventType(src, kCGEventKeyDown);
      }
      // Pumping the run loop (rather than sleeping) keeps NSWorkspace's frontmostApplication current.
      [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.05]];
    }
  }
  return 0;
}
