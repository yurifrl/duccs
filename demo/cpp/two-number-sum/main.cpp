// Two number sum: find the two values in `numbers` that add up to `target`.
// Returns them in the order they appear, or an empty vector when no pair does.
#include <iostream>
#include <vector>

std::vector<int> solve(const std::vector<int>& numbers, int target) {
    for (int i = 0; i < static_cast<int>(numbers.size()); i++) {
        for (int j = 0; j < static_cast<int>(numbers.size()); j++) {
            if (i != j && numbers[i] + numbers[j] == target) {
                return {numbers[i], numbers[j]};
            }
        }
    }
    return {};
}

#ifndef TESTING
int main() {
    const std::vector<int> pair = solve({3, 5, -4, 8, 11, 1, -1, 6}, 10);
    for (int value : pair) std::cout << value << ' ';
    std::cout << '\n';
}
#endif
