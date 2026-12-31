import AppKit
import AVFoundation
import Foundation
import ScreenCaptureKit
// rec <pid> <out.mov> <stop-file>: records only that app's largest window, also when covered, until stop-file exists
final class Rec: NSObject, SCStreamOutput, SCStreamDelegate {
  let writer: AVAssetWriter, input: AVAssetWriterInput
  var started = false, frames = 0
  init(_ url: URL, _ w: Int, _ h: Int) throws {
    writer = try AVAssetWriter(outputURL: url, fileType: .mov)
    input = AVAssetWriterInput(mediaType: .video, outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h,
      AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 30_000_000]])
    input.expectsMediaDataInRealTime = true
    writer.add(input); writer.startWriting()
  }
  func stream(_ s: SCStream, didOutputSampleBuffer b: CMSampleBuffer, of t: SCStreamOutputType) {
    guard t == .screen, let a = CMSampleBufferGetSampleAttachmentsArray(b, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
      let r = a.first?[.status] as? Int, r == SCFrameStatus.complete.rawValue else { return }
    if !started { started = true; writer.startSession(atSourceTime: b.presentationTimeStamp); print("START \(Date().timeIntervalSince1970)"); fflush(stdout) }
    if input.isReadyForMoreMediaData { input.append(b); frames += 1 }
  }
  func stream(_ s: SCStream, didStopWithError e: Error) { print("STOPPED \(e)"); fflush(stdout) }
}
_ = NSApplication.shared; NSApp.setActivationPolicy(.prohibited)
let pid = pid_t(CommandLine.arguments[1])!, out = URL(fileURLWithPath: CommandLine.arguments[2]), stop = CommandLine.arguments[3]
Task {
  do {
    let c = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: false)
    let win = c.windows.filter { $0.owningApplication?.processID == pid }.max { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }!
    print("window \(win.frame) onscreen \(win.isOnScreen)")
    let cfg = SCStreamConfiguration()
    cfg.width = Int(win.frame.width) * 2; cfg.height = Int(win.frame.height) * 2
    cfg.minimumFrameInterval = CMTime(value: 1, timescale: 30); cfg.showsCursor = false; cfg.ignoreShadowsSingleWindow = true
    let rec = try Rec(out, cfg.width, cfg.height)
    let s = SCStream(filter: SCContentFilter(desktopIndependentWindow: win), configuration: cfg, delegate: rec)
    try s.addStreamOutput(rec, type: .screen, sampleHandlerQueue: DispatchQueue(label: "f"))
    try await s.startCapture()
    while !FileManager.default.fileExists(atPath: stop) { try await Task.sleep(nanoseconds: 100_000_000) }
    try await s.stopCapture()
    rec.input.markAsFinished(); await rec.writer.finishWriting()
    print("frames \(rec.frames)"); exit(0)
  } catch { print("ERR \(error)"); exit(1) }
}
NSApp.run()
