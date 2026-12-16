import AppKit

let destination = URL(fileURLWithPath: CommandLine.arguments[1])
func rgb(_ hex: Int) -> NSColor {
    NSColor(srgbRed: CGFloat(hex >> 16) / 255,
            green: CGFloat((hex >> 8) & 255) / 255,
            blue: CGFloat(hex & 255) / 255, alpha: 1)
}
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let px = size * scale
        let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px,
            bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
            colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        let ctx = NSGraphicsContext.current!.cgContext
        ctx.scaleBy(x: CGFloat(px)/1024, y: CGFloat(px)/1024)
        let tile = NSBezierPath(roundedRect: CGRect(x: 90, y: 90, width: 844, height: 844), xRadius: 190, yRadius: 190)
        ctx.saveGState()
        ctx.setShadow(offset: CGSize(width: 0, height: -12), blur: 28, color: NSColor.black.withAlphaComponent(0.28).cgColor)
        rgb(0x171716).setFill()
        tile.fill()
        ctx.restoreGState()
        NSGradient(starting: rgb(0x121210), ending: rgb(0x272725))!.draw(in: tile, angle: 85)
        tile.lineWidth = 4
        rgb(0x343432).setStroke()
        tile.stroke()
        func ribbon(_ points: [(CGFloat, CGFloat)], _ from: Int, _ to: Int) {
            let p = NSBezierPath()
            p.move(to: NSPoint(x: points[0].0, y: points[0].1))
            for (x, y) in points.dropFirst() { p.line(to: NSPoint(x: x, y: y)) }
            p.close()
            NSGradient(starting: rgb(from), ending: rgb(to))!.draw(in: p, angle: 65)
        }
        ribbon([(225, 526), (389, 759), (820, 759), (719, 613), (478, 613), (421, 526)], 0xff5822, 0xff9244)
        ribbon([(799, 498), (635, 265), (204, 265), (305, 411), (546, 411), (603, 498)], 0xff501b, 0xff7734)
        NSGraphicsContext.restoreGraphicsState()
        let name = "icon_\(size)x\(size)" + (scale == 1 ? "" : "@2x") + ".png"
        try rep.representation(using: .png, properties: [:])!.write(to: destination.appendingPathComponent(name))
    }
}
