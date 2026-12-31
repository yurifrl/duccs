struct Record { len: u32 }
#[inline(never)]
fn increment(n: u32) -> u32 {
    n + 1
}
#[inline(never)]
fn measure(row: &Record, depth: u32) -> u32 {
    if depth > 0 { return measure(row, depth - 1); }
    let earlier = row.len;
    let local = row.len + 5;
    let bytes: [u8; 4] = *b"DUCC";
    let answer = increment(local);
    answer + u32::from(bytes[1]) - 0x55 + earlier - 37
}
fn main() {
    let row = Record { len: 37 };
    println!("{}", measure(&row, 2));
}
