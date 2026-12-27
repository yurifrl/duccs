//! Two number sum: find the two values in `numbers` that add up to `target`.

/// The pair in the order it appears, or `None` when no two values add up to `target`.
fn solve(numbers: &[i32], target: i32) -> Option<(i32, i32)> {
    for (i, first) in numbers.iter().enumerate() {
        for (j, second) in numbers.iter().enumerate() {
            if i != j && first + second == target {
                return Some((*first, *second));
            }
        }
    }
    None
}

fn main() {
    println!("{:?}", solve(&[3, 5, -4, 8, 11, 1, -1, 6], 10));
}

#[cfg(test)]
mod tests {
    use super::solve;

    #[test]
    fn finds_the_pair() {
        assert_eq!(solve(&[3, 5, -4, 8, 11, 1, -1, 6], 10), Some((11, -1)));
        assert_eq!(solve(&[1, 2, 3], 5), Some((2, 3)));
    }

    #[test]
    fn finds_nothing_when_no_pair_adds_up() {
        assert_eq!(solve(&[1, 2, 3], 100), None);
        assert_eq!(solve(&[5], 10), None);
    }
}
