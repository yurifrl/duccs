#include "record.hpp"
#include <stdio.h>
static unsigned increment(unsigned n) {
  return n + 1;
}
static unsigned measure(Record row) {
  unsigned earlier = row.len;
  unsigned local = row.len + 5;
  unsigned char bytes[4] = {0x44, 0x55, 0x43, 0x43};
  unsigned after = increment(local);
  return after + bytes[1] - 0x55 + earlier - 37;
}
int main() {
  Record row = {37};
  printf("%u\n", measure(row));
  return 0;
}
