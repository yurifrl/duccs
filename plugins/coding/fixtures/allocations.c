#include <stdlib.h>
__attribute__((import_module("fixture"), import_name("observe")))
extern void observe(int phase);
static volatile unsigned char *retained;
__attribute__((noinline)) static unsigned char *siteA(void) {
  return malloc(64);
}
__attribute__((noinline)) static unsigned char *siteB(void) {
  return malloc(128);
}
__attribute__((noinline)) static unsigned char *siteC(void) {
  return malloc(32);
}
int main(void) {
  observe(0);
  unsigned char *a = siteA();
  a[0] = 11;
  observe(1);
  retained = siteB();
  retained[0] = 22;
  observe(2);
  free(a);
  observe(3);
  volatile unsigned char *lost = siteC();
  lost[0] = 33;
  lost = NULL;
  observe(4);
  return 0;
}
