import Foundation
import AppKit

// Generates a crisp 1024x1024 PNG icon for BeatLine Control Tower using CoreGraphics
let size = 1024
let colorSpace = CGColorSpaceCreateDeviceRGB()
guard let ctx = CGContext(
    data: nil,
    width: size,
    height: size,
    bitsPerComponent: 8,
    bytesPerRow: size * 4,
    space: colorSpace,
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
) else {
    fputs("Failed to create CGContext\n", stderr)
    exit(1)
}

let rect = CGRect(x: 0, y: 0, width: size, height: size)

// Rounded macOS icon squircle background
let bgPath = CGPath(roundedRect: rect.insetBy(dx: 40, dy: 40), cornerWidth: 210, cornerHeight: 210, transform: nil)
ctx.saveGState()
ctx.addPath(bgPath)
ctx.clip()

let bgColors = [
    CGColor(red: 0.04, green: 0.06, blue: 0.14, alpha: 1.0),
    CGColor(red: 0.10, green: 0.12, blue: 0.28, alpha: 1.0)
] as CFArray
if let grad = CGGradient(colorsSpace: colorSpace, colors: bgColors, locations: [0.0, 1.0]) {
    ctx.drawLinearGradient(grad, start: CGPoint(x: 0, y: 0), end: CGPoint(x: 0, y: CGFloat(size)), options: [])
}

// Subtle 4-lane track columns
let laneColors: [(CGFloat, CGFloat, CGFloat)] = [
    (0.00, 0.96, 0.83), // Cyan
    (0.22, 0.71, 1.00), // Sky Blue
    (1.00, 0.18, 0.58), // Pink
    (1.00, 0.82, 0.40)  // Gold
]

let trackLeft: CGFloat = 152
let trackWidth: CGFloat = 720
let laneW = trackWidth / 4.0

for i in 0..<4 {
    let lx = trackLeft + CGFloat(i) * laneW
    ctx.setFillColor(red: 1, green: 1, blue: 1, alpha: i % 2 == 0 ? 0.03 : 0.06)
    ctx.fill(CGRect(x: lx, y: 80, width: laneW, height: 864))
    if i > 0 {
        ctx.setStrokeColor(red: 0.55, green: 0.68, blue: 1.0, alpha: 0.22)
        ctx.setLineWidth(4)
        ctx.move(to: CGPoint(x: lx, y: 80))
        ctx.addLine(to: CGPoint(x: lx, y: 944))
        ctx.strokePath()
    }
}

// Draw 4 non-overlapping rhythm tiles (including 1 hold tile!)
struct TileSpec {
    let lane: Int
    let y: CGFloat
    let h: CGFloat
    let stripeRatio: CGFloat
    let isHold: Bool
}
let tiles = [
    TileSpec(lane: 0, y: 240, h: 155, stripeRatio: 0.50, isHold: false),
    TileSpec(lane: 2, y: 425, h: 155, stripeRatio: 0.38, isHold: false),
    TileSpec(lane: 1, y: 610, h: 250, stripeRatio: 0.25, isHold: true),
]

for t in tiles {
    let (r, g, b) = laneColors[t.lane]
    let x = trackLeft + CGFloat(t.lane) * laneW + 18
    let w = laneW - 36
    let tileRect = CGRect(x: x, y: t.y, width: w, height: t.h)
    let path = CGPath(roundedRect: tileRect, cornerWidth: 24, cornerHeight: 24, transform: nil)
    ctx.addPath(path)
    ctx.setFillColor(red: r * 0.22, green: g * 0.24, blue: b * 0.35 + 0.14, alpha: 0.95)
    ctx.fillPath()
    ctx.addPath(path)
    ctx.setStrokeColor(red: r, green: g, blue: b, alpha: 1.0)
    ctx.setLineWidth(10)
    ctx.strokePath()

    if t.isHold {
        let rail = CGPath(roundedRect: CGRect(x: x + w/2 - 10, y: t.y + 95, width: 20, height: t.h - 125), cornerWidth: 10, cornerHeight: 10, transform: nil)
        ctx.addPath(rail)
        ctx.setFillColor(red: r, green: g, blue: b, alpha: 0.85)
        ctx.fillPath()
    }

    // Golden sweet-spot stripe
    let sy = t.y + t.h * t.stripeRatio
    ctx.setFillColor(red: 1.0, green: 0.82, blue: 0.40, alpha: 1.0)
    ctx.fill(CGRect(x: x + 6, y: sy - 9, width: w - 12, height: 18))
    ctx.setFillColor(red: 1, green: 1, blue: 1, alpha: 1.0)
    ctx.fill(CGRect(x: x + 12, y: sy - 3, width: w - 24, height: 6))
}

// Glowing Beat Line near bottom
let beatY: CGFloat = 290
ctx.setFillColor(red: 0.0, green: 0.96, blue: 0.83, alpha: 0.25)
ctx.fill(CGRect(x: 60, y: beatY - 24, width: 904, height: 48))
ctx.setFillColor(red: 0.0, green: 0.96, blue: 0.83, alpha: 1.0)
ctx.fill(CGRect(x: 60, y: beatY - 7, width: 904, height: 14))
ctx.setFillColor(red: 1, green: 1, blue: 1, alpha: 0.9)
ctx.fill(CGRect(x: 60, y: beatY - 2, width: 904, height: 4))

ctx.restoreGState()

// Outer subtle border
ctx.addPath(bgPath)
ctx.setStrokeColor(red: 0.0, green: 0.96, blue: 0.83, alpha: 0.55)
ctx.setLineWidth(14)
ctx.strokePath()

guard let cgImg = ctx.makeImage() else { exit(1) }
let rep = NSBitmapImageRep(cgImage: cgImg)
guard let pngData = rep.representation(using: .png, properties: [:]) else { exit(1) }

let outPath = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon_1024.png"
try pngData.write(to: URL(fileURLWithPath: outPath))
print("Generated icon PNG at \(outPath)")
