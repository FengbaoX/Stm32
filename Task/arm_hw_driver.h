#ifndef _ARM_HW_DRIVER_H_
#define _ARM_HW_DRIVER_H_

#include "main.h"
#include "Damiao/damiao.h"
#include "fdcan.h" // 替换为实际的 CAN 头文件
#define Gimbal_zero_angle 3383

void Damiao_Enable(void);
void Damiao_DisEnable(void);
void Damiao_Send(void * argument); // 原 Damiao_Send

#endif
