// Prints the CGWindowID of the first normal-layer window owned by the given PID.
// Used by capture.sh: `screencapture -l<id>` grabs the window even when it sits
// under the menu bar, with no shadow and regardless of what covers it.
import CoreGraphics
import Foundation

guard CommandLine.arguments.count > 1, let pid = Int32(CommandLine.arguments[1]) else {
    exit(2)
}
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
    as? [[String: Any]] ?? []
for w in list {
    guard
        let owner = w[kCGWindowOwnerPID as String] as? Int,
        let num = w[kCGWindowNumber as String] as? Int,
        let layer = w[kCGWindowLayer as String] as? Int,
        owner == Int(pid), layer == 0, num > 0
    else { continue }
    print(num)
    exit(0)
}
exit(1)
