CXX ?= c++
CXXFLAGS ?= -std=c++17 -Wall -Wextra

run: main
	./main

main: main.cpp
	$(CXX) $(CXXFLAGS) main.cpp -o main

test: tests.cpp main.cpp
	$(CXX) $(CXXFLAGS) tests.cpp -o tests && ./tests

clean:
	rm -f main tests

.PHONY: run test clean
