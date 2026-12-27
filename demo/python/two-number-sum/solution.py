"""Two number sum: find the two values in `numbers` that add up to `target`."""


def solve(numbers: list[int], target: int) -> list[int]:
    """The pair in the order it appears, or an empty list when no pair adds up."""
    for i, first in enumerate(numbers):
        for j, second in enumerate(numbers):
            if i != j and first + second == target:
                return [first, second]
    return []


if __name__ == "__main__":
    print(solve([3, 5, -4, 8, 11, 1, -1, 6], 10))
