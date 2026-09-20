#ifndef __RS485_H__
#define __RS485_H__

#include "main.h"

#define RS485_1_DATALEN		50
#define RS485TX_1_DATALEN	4
#define RS485_2_DATALEN		1
#define RS485TX_2_DATALEN
#define RS485_1_TXEN_PORT		GPIOC
#define RS485_1_TXEN_PIN		GPIO_PIN_8

#define RS485_2_TXEN_PORT		GPIOC
#define RS485_2_TXEN_PIN		GPIO_PIN_8
#define Angle_To_pi 0.0174533f

typedef union{
	float float_num;
	uint8_t D_Data[4];
}float_to_32IEEE;

typedef struct 
{
	float_to_32IEEE YAW_Target;
	float_to_32IEEE Yaw;
	float_to_32IEEE	Pitch;
	float_to_32IEEE	Roll;
	float_to_32IEEE Yaw_Speed;
	float_to_32IEEE Yaw_Yaw_offest;
	uint32_t CNT;
	uint8_t RS485Connect;
	uint32_t CRC16;
	uint8_t Other_Flag;
}RS485_RX_DataStructure;

void RS485_1_Init(void);
void RS485_2_Init(void);

void RS485_1_TX(uint8_t* Data, uint8_t len);
void RS485_2_TX(uint8_t* Data, uint8_t len);

void RS485_1_CallBack(void);
void RS485_Data_slove(uint8_t* data);

void RS485_2_CallBack(void);

extern RS485_RX_DataStructure RX_Data_Ctrl;

#endif
