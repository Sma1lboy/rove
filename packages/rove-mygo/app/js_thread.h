#pragma once
typedef struct msg {
  char *op, *arg;
  struct msg* next;
} msg;
msg* nextMsg(void);
void answer(char* reply);
void jsStartC(void);
void jsOpenC(void);
void post(char* src);
void latOnC(void);
void call(char* fn, char* arg, int ack);
void trimC(int how);
void heapC(void);
void byeC(void);
