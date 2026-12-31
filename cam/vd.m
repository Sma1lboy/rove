// vd <width> <height>: a second display with two pixels a point, which the Mac's own display then mirrors. It lives as long as this runs.
#import <Cocoa/Cocoa.h>
@interface CGVirtualDisplayMode : NSObject
- (instancetype)initWithWidth:(NSUInteger)width height:(NSUInteger)height refreshRate:(double)refreshRate;
@end
@interface CGVirtualDisplaySettings : NSObject
@property (nonatomic) unsigned int hiDPI;
@property (nonatomic, strong) NSArray<CGVirtualDisplayMode *> *modes;
@end
@class CGVirtualDisplay;
@interface CGVirtualDisplayDescriptor : NSObject
@property (nonatomic, strong) dispatch_queue_t queue;
@property (nonatomic, strong) NSString *name;
@property (nonatomic) unsigned int maxPixelsWide, maxPixelsHigh;
@property (nonatomic) CGSize sizeInMillimeters;
@property (nonatomic) unsigned int productID, vendorID, serialNum;
@end
@interface CGVirtualDisplay : NSObject
- (instancetype)initWithDescriptor:(CGVirtualDisplayDescriptor *)descriptor;
- (BOOL)applySettings:(CGVirtualDisplaySettings *)settings;
@property (readonly) CGDirectDisplayID displayID;
@end
int main(int argc, char **argv) { @autoreleasepool {
  int w = atoi(argv[1]), h = atoi(argv[2]);
  CGDirectDisplayID was = CGMainDisplayID();
  CGVirtualDisplayDescriptor *d = [CGVirtualDisplayDescriptor new];
  d.queue = dispatch_get_main_queue(); d.name = @"Film"; d.maxPixelsWide = w * 2; d.maxPixelsHigh = h * 2;
  d.sizeInMillimeters = CGSizeMake(w * 25.4 / 110, h * 25.4 / 110); d.productID = 0x1234; d.vendorID = 0x3456; d.serialNum = 1;
  CGVirtualDisplay *v = [[CGVirtualDisplay alloc] initWithDescriptor:d];
  CGVirtualDisplaySettings *s = [CGVirtualDisplaySettings new]; s.hiDPI = 1;
  s.modes = @[[[CGVirtualDisplayMode alloc] initWithWidth:w height:h refreshRate:60]];
  printf("display %u applied %d\n", v.displayID, [v applySettings:s]); fflush(stdout);
  if (argc > 3) { CGDisplayConfigRef c; CGBeginDisplayConfiguration(&c); CGConfigureDisplayMirrorOfDisplay(c, was, v.displayID); printf("mirror %d\n", CGCompleteDisplayConfiguration(c, kCGConfigureForSession)); fflush(stdout); }
  [[NSRunLoop mainRunLoop] run];
} }
