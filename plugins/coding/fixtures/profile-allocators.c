#include <stdlib.h>
__attribute__((import_module("fixture"), import_name("observe")))
extern void observe(int phase);

int main(void) {
  volatile unsigned char *a = calloc(3, 11);
  a[0] = 1;
  observe(0);
  volatile unsigned char *b = malloc(17);
  b[0] = 2;
  b = realloc((void *)b, 29);
  b[28] = 5;
  observe(1);
  void *c;
  if (posix_memalign(&c, 16, 48)) return 1;
  ((volatile unsigned char *)c)[0] = 3;
  observe(2);
  free(c);
  observe(3);
  volatile unsigned char *d = aligned_alloc(16, 32);
  d[0] = 4;
  observe(4);
  free((void *)a);
  free((void *)b);
  free((void *)d);
  return 0;
}
