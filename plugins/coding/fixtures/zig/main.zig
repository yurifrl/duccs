const std = @import("std");
const Record = @import("values.zig").Record;
noinline fn increment(n: u32) u32 {
    return n + 1;
}
noinline fn measure(row: Record) u32 {
    const earlier = row.len;
    const local = row.len + 5;
    const bytes: []const u8 = "DUCC";
    const after = increment(local);
    return after + bytes[1] - 0x55 + earlier - 37;
}
pub fn main(init: std.process.Init) !void {
    const row = Record{ .len = 37 };
    const answer = measure(row);
    var buffer: [128]u8 = undefined;
    var out = std.Io.File.stdout().writer(init.io, &buffer);
    try out.interface.print("{d}\n", .{answer});
    try out.interface.flush();
}
