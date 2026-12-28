#include "attachments_picture.h"

#import <ImageIO/ImageIO.h>
#import <Foundation/Foundation.h>
#include <math.h>
#include <string.h>

// The picture shrunk until its shorter side is `shortest`, turned as its EXIF
// says, as PNG. w and h are the full size after turning.
int thumbnail(const char* path, const void* bytes, long n, int shortest, int* w, int* h, void** png, long* size) {
  @autoreleasepool {
    CGImageSourceRef source =
        path ? CGImageSourceCreateWithURL((CFURLRef)[NSURL fileURLWithPath:@(path)], NULL)
             : CGImageSourceCreateWithData((CFDataRef)[NSData dataWithBytes:bytes length:n], NULL);
    if (!source) return 0;
    NSDictionary* about = CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source, 0, NULL));
    double width = [about[(id)kCGImagePropertyPixelWidth] doubleValue];
    double height = [about[(id)kCGImagePropertyPixelHeight] doubleValue];
    if (width <= 0 || height <= 0) {
      CFRelease(source);
      return 0;
    }
    if ([about[(id)kCGImagePropertyOrientation] intValue] > 4) {
      double was = width;
      width = height;
      height = was;
    }
    double scale = MIN(1, shortest / MIN(width, height));
    NSDictionary* how = @{
      (id)kCGImageSourceCreateThumbnailFromImageAlways : @YES,
      (id)kCGImageSourceCreateThumbnailWithTransform : @YES,
      (id)kCGImageSourceThumbnailMaxPixelSize : @(MIN(4096, (int)lround(MAX(width, height) * scale))),
    };
    CGImageRef small = CGImageSourceCreateThumbnailAtIndex(source, 0, (CFDictionaryRef)how);
    CFRelease(source);
    if (!small) return 0;
    NSMutableData* out = [NSMutableData data];
    CGImageDestinationRef to = CGImageDestinationCreateWithData((CFMutableDataRef)out, CFSTR("public.png"), 1, NULL);
    CGImageDestinationAddImage(to, small, NULL);
    int done = CGImageDestinationFinalize(to);
    CFRelease(to);
    CGImageRelease(small);
    if (!done) return 0;
    *w = (int)width;
    *h = (int)height;
    *size = out.length;
    *png = malloc(out.length);
    memcpy(*png, out.bytes, out.length);
    return 1;
  }
}
