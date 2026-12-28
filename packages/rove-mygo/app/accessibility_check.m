//go:build automation

#import <AppKit/AppKit.h>
#include <stdbool.h>
#include "accessibility_check.h"

#pragma clang diagnostic ignored "-Wdeprecated-declarations"

static NSArray* const NAMES(void) {
  return @[ @"AXRole", @"AXSubrole", @"AXTitle", @"AXDescription", @"AXValue", @"AXHelp", @"AXEnabled", @"AXFocused", @"AXExpanded",
            @"AXSelected", @"AXPopupValue", @"AXARIACurrent", @"AXPlaceholderValue", @"AXElementBusy", @"AXInvalid" ];
}

static id valueOf(id element, NSString* name) {
  @try {
    if ([name isEqual:@"AXTitle"]) return [element accessibilityTitle];
    if ([name isEqual:@"AXDescription"]) return [element accessibilityLabel];
    if ([name isEqual:@"AXValue"]) return [element accessibilityValue];
    if ([name isEqual:@"AXExpanded"]) return [element isAccessibilityExpanded] ? @YES : @NO;
    if ([name isEqual:@"AXSelected"]) return [element isAccessibilitySelected] ? @YES : @NO;
    if ([name isEqual:@"AXPlaceholderValue"]) return [element accessibilityPlaceholderValue];
    if ([name isEqual:@"AXFocused"]) return [element isAccessibilityFocused] ? @YES : @NO;
    if (![[element accessibilityAttributeNames] containsObject:name] && ![name isEqual:@"AXSubrole"]) return nil;
    return [element accessibilityAttributeValue:name];
  } @catch (NSException* e) {
    return nil;
  }
}

static NSDictionary* describe(id element) {
  NSMutableDictionary* all = [NSMutableDictionary dictionary];
  for (NSString* name in NAMES()) {
    id value = valueOf(element, name);
    if ([value isKindOfClass:NSString.class] || [value isKindOfClass:NSNumber.class]) all[[name substringFromIndex:2]] = value;
  }
  NSRect f = [element accessibilityFrame];
  all[@"frame"] = @[ @(f.origin.x), @(f.origin.y), @(f.size.width), @(f.size.height) ];
  all[@"actions"] = [element accessibilityActionNames] ?: @[];
  NSMutableArray* children = [NSMutableArray array];
  for (id child in [element accessibilityChildren]) [children addObject:describe(child)];
  all[@"children"] = children;
  return all;
}

static NSView* surfaceIn(NSView* view) {
  if ([view.accessibilityChildren.firstObject isKindOfClass:NSClassFromString(@"MyGoAccessibilityElement")]) return view;
  for (NSView* child in view.subviews) {
    NSView* found = surfaceIn(child);
    if (found) return found;
  }
  return nil;
}

static NSArray* top(void* window) {
  return surfaceIn(((__bridge NSWindow*)window).contentView).accessibilityChildren ?: @[];
}

char* accessOutline(void* window) {
  NSWindow* w = (__bridge NSWindow*)window;
  extern int accessQuestions(void);
  NSMutableArray* rows = [NSMutableArray array];
  void (^ask)(NSString*, id, NSString*) = ^(NSString* of, id object, NSString* name) {
    if ([@[ @"AXSections", @"AXFocusedUIElement" ] containsObject:name]) return;
    int before = accessQuestions();
    id value = nil;
    @try {
      value = [object accessibilityAttributeValue:name];
    } @catch (NSException* e) {
    }
    [rows addObject:@[ of, name, @(accessQuestions() - before) ]];
    (void)value;
  };
  for (NSString* name in [NSApp accessibilityAttributeNames]) ask(@"app", NSApp, name);
  for (NSString* name in [w accessibilityAttributeNames]) ask(@"window", w, name);
  NSData* json = [NSJSONSerialization dataWithJSONObject:rows options:0 error:nil];
  return strdup([[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding].UTF8String);
}

char* accessDump(void* window) {
  NSMutableArray* all = [NSMutableArray array];
  for (id element in top(window)) [all addObject:describe(element)];
  NSData* json = [NSJSONSerialization dataWithJSONObject:all options:0 error:nil];
  return strdup([[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding].UTF8String);
}

static id find(NSArray* elements, NSString* role, NSString* name) {
  for (id element in elements) {
    NSString* title = [element accessibilityTitle];
    if ([valueOf(element, @"AXRole") isEqual:role] && [(title.length ? title : [element accessibilityLabel]) isEqual:name]) return element;
    id inside = find([element accessibilityChildren], role, name);
    if (inside) return inside;
  }
  return nil;
}

bool accessDo(void* window, const char* role, const char* name, const char* action, const char* text) {
  id element = find(top(window), @(role), @(name));
  NSString* asked = @(action);
  if (!element) return false;
  if ([asked isEqual:@"focus"]) [element setAccessibilityFocused:YES];
  else if ([asked isEqual:@"value"]) [element setAccessibilityValue:@(text)];
  else if ([asked isEqual:@"insert"]) [element setAccessibilitySelectedText:@(text)];
  else if (![[element accessibilityActionNames] containsObject:asked]) return false;
  else [element accessibilityPerformAction:asked];
  return true;
}
