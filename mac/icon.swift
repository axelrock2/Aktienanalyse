// Zeichnet das App-Symbol: swift mac/icon.swift ziel.iconset
import Cocoa
let ziel = CommandLine.arguments[1]
try! FileManager.default.createDirectory(atPath: ziel, withIntermediateDirectories: true)
func farbe(_ h: Int) -> NSColor { NSColor(srgbRed: CGFloat(h >> 16 & 255)/255, green: CGFloat(h >> 8 & 255)/255, blue: CGFloat(h & 255)/255, alpha: 1) }
func bild(_ px: Int, _ name: String) {
    let r = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: r)
    let t = NSAffineTransform(); t.scale(by: CGFloat(px) / 1024); t.concat()
    let k = NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 186, yRadius: 186)
    NSGradient(starting: farbe(0x2C3746), ending: farbe(0x141820))!.draw(in: k, angle: -90)
    // Drei Kerzen, darueber die Trendlinie
    for (x, u, o, du, dO, f) in [(300.0, 330.0, 500.0, 280.0, 560.0, 0xE06A72), (512, 400, 600, 340, 650, 0x54B183), (724, 500, 720, 440, 780, 0x54B183)] {
        farbe(f).setFill()
        NSBezierPath(roundedRect: NSRect(x: x - 11, y: du, width: 22, height: dO - du), xRadius: 11, yRadius: 11).fill()
        NSBezierPath(roundedRect: NSRect(x: x - 56, y: u, width: 112, height: o - u), xRadius: 22, yRadius: 22).fill()
    }
    NSGraphicsContext.restoreGraphicsState()
    try! r.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(ziel)/\(name).png"))
}
for g in [16, 32, 128, 256, 512] { bild(g, "icon_\(g)x\(g)"); bild(g * 2, "icon_\(g)x\(g)@2x") }
