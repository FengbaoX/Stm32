#ifndef _JUDGE_TASK_H_
#define _JUDGE_TASK_H_

#include "main.h"                  // Device header


#include "FreeRTOS.h"
#include "task.h"
#include "queue.h"
#include "croutine.h"
#include "FreeRTOSConfig.h"

#include "usart.h"
#include "judgement_info/judgement_info.h"
#include "CRC/protocol.h"
#define JUDGE_BUFFER_LEN 		100
#define JUDGE_INTER_TIME 		2
 #ifndef __cplusplus /* In C++, 'bool', 'true' and 'false' and keywords */
    #define bool _Bool
    #define true 1
    #define false 0
  #else
    #ifdef __GNUC__
      /* GNU C++ supports direct inclusion of stdbool.h to provide C99
         compatibility by defining _Bool */
      #define _Bool bool
    #endif
  #endif


#define FRAME_HEADER   0xA5
#define MAX_RX_LEN 255
typedef unsigned char u8;
//void Judge_task(uint8_t *buffer, uint8_t data_length);
void Judge_Init(void);
void Judge_task(uint8_t *buffer);
void Judge_DataVerify(u8 *Buff);
void Judge_Task(uint16_t Size);
extern uint8_t buffer[2][JUDGE_BUFFER_LEN];

#endif


