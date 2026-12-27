import unittest

from solution import solve


class TwoNumberSum(unittest.TestCase):
    def test_finds_the_pair(self):
        self.assertEqual(solve([3, 5, -4, 8, 11, 1, -1, 6], 10), [11, -1])
        self.assertEqual(solve([1, 2, 3], 5), [2, 3])

    def test_finds_nothing_when_no_pair_adds_up(self):
        self.assertEqual(solve([1, 2, 3], 100), [])
        self.assertEqual(solve([5], 10), [])


if __name__ == "__main__":
    unittest.main()
