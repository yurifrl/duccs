#define TESTING
#include "main.cpp"

#include <cassert>

int main() {
    assert((solve({3, 5, -4, 8, 11, 1, -1, 6}, 10) == std::vector<int>{11, -1}));
    assert((solve({1, 2, 3}, 5) == std::vector<int>{2, 3}));
    assert(solve({1, 2, 3}, 100).empty());
    assert(solve({5}, 10).empty());
    std::cout << "ok\n";
}
