#ifndef _RS485_H_
#define	_RS485_H_
#include "main.h"
#define RS485_1_DataLen 50
#define RS485_2_DataLen 5
#define Angle_To_pi 0.0174533f
typedef union{
	float float_num;
	uint8_t D_Data[4];
}float_to_32IEEE;

typedef enum
{
	Chassis_Normal_Mood,
	Track_Mood,
	C_Mood,
	Dipa_mode,//µÕ≈¿ƒ£ Ω
	Padi_mode,
}ChassisDef;

extern ChassisDef Chassis_mode;

void RS485_1_Init(void);
void RS485_2_Init(void);

void RS485_1_Send(void);
void RS485_2_Send(uint8_t* TX_Data);

void RS485_1_IdleCallback(void);
void RS485_2_IdleCallback(void);
void RS485_2_SendFOCmoter(uint16_t head, int16_t TargetAngle, uint8_t flag_mode);

#endif
