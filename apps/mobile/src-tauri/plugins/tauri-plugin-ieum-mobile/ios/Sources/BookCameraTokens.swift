import UIKit

/// Mobile design system tokens mirrored 1-to-1 from `apps/mobile/src/renderer/styles/m-tokens.css`
/// and `packages/ui/src/tokens.css` (light and dark themes). Verified by `tests/ios-book-camera.test.ts`.
internal enum BookCameraTokens {
    // Light and dark hex color values.
    static let surfaceLightHex: UInt32 = 0xFFFFFF
    static let surfaceDarkHex: UInt32 = 0x1E1E1E

    static let surfaceSubtleLightHex: UInt32 = 0xF6F7F9
    static let surfaceSubtleDarkHex: UInt32 = 0x2A2A2A

    static let textPrimaryLightHex: UInt32 = 0x232425
    static let textPrimaryDarkHex: UInt32 = 0xE4E4E4

    static let textSecondaryLightHex: UInt32 = 0x5C6066
    static let textSecondaryDarkHex: UInt32 = 0xB4B4B8

    static let borderLightHex: UInt32 = 0xE3E6EA
    static let borderDarkHex: UInt32 = 0x3A3A3A

    static let primaryLightHex: UInt32 = 0x232425
    static let primaryDarkHex: UInt32 = 0xE4E4E4

    static let onPrimaryLightHex: UInt32 = 0xFFFFFF
    static let onPrimaryDarkHex: UInt32 = 0x1E1E1E

    static let accentLightHex: UInt32 = 0x4338CA
    static let accentDarkHex: UInt32 = 0xA5B4FC

    static let selectedBgLightHex: UInt32 = 0xEEF0FF
    static let selectedBgDarkHex: UInt32 = 0x2B2D4A

    static let dangerLightHex: UInt32 = 0xD13438
    static let dangerDarkHex: UInt32 = 0xF28B82

    static let scrimHex: UInt32 = 0x000000
    static let scrimLightAlpha: CGFloat = 0.50
    static let scrimDarkAlpha: CGFloat = 0.60

    static let cameraCanvasHex: UInt32 = 0x111214

    // Type scale (points, matching rem scale at 16px root).
    static let textTitleL: CGFloat = 22
    static let textTitleM: CGFloat = 17
    static let textBody: CGFloat = 16
    static let textBodyS: CGFloat = 14
    static let textCaption: CGFloat = 12

    // Spacing (points, 4pt grid).
    static let spaceHalf: CGFloat = 2
    static let space1: CGFloat = 4
    static let space2: CGFloat = 8
    static let space3: CGFloat = 12
    static let space4: CGFloat = 16
    static let space5: CGFloat = 20
    static let space6: CGFloat = 24
    static let space8: CGFloat = 32

    // Shape radii.
    static let radiusControl: CGFloat = 12
    static let radiusCard: CGFloat = 12
    static let radiusSheet: CGFloat = 20
    static let radiusFull: CGFloat = 999

    // Touch targets and chrome sizes.
    static let hit: CGFloat = 48
    static let appbarHeight: CGFloat = 56
    static let selectedRingWidth: CGFloat = 2

    // Dynamic colors adapting to light and dark interface styles.
    static let surface = dynamicColor(light: surfaceLightHex, dark: surfaceDarkHex)
    static let surfaceSubtle = dynamicColor(light: surfaceSubtleLightHex, dark: surfaceSubtleDarkHex)
    static let textPrimary = dynamicColor(light: textPrimaryLightHex, dark: textPrimaryDarkHex)
    static let textSecondary = dynamicColor(light: textSecondaryLightHex, dark: textSecondaryDarkHex)
    static let border = dynamicColor(light: borderLightHex, dark: borderDarkHex)
    static let primary = dynamicColor(light: primaryLightHex, dark: primaryDarkHex)
    static let onPrimary = dynamicColor(light: onPrimaryLightHex, dark: onPrimaryDarkHex)
    static let accent = dynamicColor(light: accentLightHex, dark: accentDarkHex)
    static let selectedBg = dynamicColor(light: selectedBgLightHex, dark: selectedBgDarkHex)
    static let danger = dynamicColor(light: dangerLightHex, dark: dangerDarkHex)
    static let scrim = UIColor { traits in
        let alpha = traits.userInterfaceStyle == .dark ? scrimDarkAlpha : scrimLightAlpha
        return rgbColor(scrimHex, alpha: alpha)
    }
    static let cameraCanvas = rgbColor(cameraCanvasHex, alpha: 1.0)

    static func rgbColor(_ hex: UInt32, alpha: CGFloat = 1.0) -> UIColor {
        let r = CGFloat((hex >> 16) & 0xFF) / 255.0
        let g = CGFloat((hex >> 8) & 0xFF) / 255.0
        let b = CGFloat(hex & 0xFF) / 255.0
        return UIColor(red: r, green: g, blue: b, alpha: alpha)
    }

    static func dynamicColor(light: UInt32, dark: UInt32, alpha: CGFloat = 1.0) -> UIColor {
        return UIColor { traits in
            let hex = traits.userInterfaceStyle == .dark ? dark : light
            return rgbColor(hex, alpha: alpha)
        }
    }

    static func scaledFont(
        size: CGFloat,
        weight: UIFont.Weight,
        textStyle: UIFont.TextStyle
    ) -> UIFont {
        let base = UIFont.systemFont(ofSize: size, weight: weight)
        return UIFontMetrics(forTextStyle: textStyle).scaledFont(for: base)
    }
}
