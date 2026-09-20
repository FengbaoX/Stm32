#ifndef _MYCAN_H_
#define _MYCAN_H_

#include "main.h"
#include "fdcan.h"

#define Joint1_DM8009_RX_ID 0x11
#define Joint1_DM8009_TX_ID 0x01

#define Joint2_DM8009_RX_ID 0x12
#define Joint2_DM8009_TX_ID 0x02

#define Joint3_DM8009_RX_ID 0x13
#define Joint3_DM8009_TX_ID 0x03

#define Joint4_DM4310_RX_ID 0x14
#define Joint4_DM4310_TX_ID 0x04

#define Joint5_DM4310_RX_ID 0x15
#define Joint5_DM4310_TX_ID 0x05

#define Joint6_DM4310_RX_ID 0x16
#define Joint6_DM4310_TX_ID 0x06

#define Joint7_M2006_RX_ID 0x201
#define Joint7_M2006_TX_ID 0x200

#define get_motor_measure(ptr, Data)\
{                                               				\
    if((ptr)->ecd - (ptr)->last_ecd > 4096) (ptr)->count--;\
	else if((ptr)->ecd - (ptr)->last_ecd < -4096 ) (ptr)->count++;\
    (ptr)->last_ecd      = (ptr)->ecd;\
    (ptr)->ecd           = Data[0] << 8 | Data[1];\
    (ptr)->speed_rpm     = Data[2] << 8 | Data[3];\
    (ptr)->given_current = Data[4] << 8 | Data[5];\
    (ptr)->temperature   = Data[6];\
    (ptr)->all_ecd       = (ptr)->count*8191 + (ptr)->ecd;\
}


#define get_lower_measure(ptr, Data)\
{                                                                     \
	ptr.shooter_barrel_heat_limit = (uint16_t)(Data[0] << 8 | Data[1]);\
	ptr.Angular_Speed = (uint16_t)(Data[2] << 8 | Data[3]);\
	ptr.shooter_barrel_cooling_value = (uint16_t)(Data[4] << 8 | Data[5]);\
	ptr.robot_id = Data[6];\
	ptr.robot_level = Data[7];\
}//ptr.shooter_17mm_1_barrel_heat = (uint16_t)((rx_message).Data[2] << 8 | (rx_message).Data[3]);

#define CubeMars_foc_motor_measure(ptr, Data)\
{											\
	if ((ptr)->ecd - (ptr)->last_ecd > 8192)\
		(ptr)->count--;\
	else if ((ptr)->ecd - (ptr)->last_ecd < -8192)\
		(ptr)->count++;\
		(ptr)->last_ecd = (ptr)->ecd;\
		(ptr)->ecd = Data[0]<<8|Data[1];\
		(ptr)->all_ecd = (ptr)->count * 16384 + (ptr)->ecd;\
}


typedef struct{
	FDCAN_HandleTypeDef *hcan;
	FDCAN_TxHeaderTypeDef Header;
	uint8_t Data[8];
}FDCAN_TxFrame_TypeDef;

typedef struct{
	FDCAN_HandleTypeDef *hcan;
	FDCAN_RxHeaderTypeDef Header;
	uint8_t Data[8];
}FDCAN_RxFrame_TypeDef;


typedef struct   
{
	uint16_t ecd;
	int16_t  speed_rpm;
	int16_t  given_current;
	uint8_t  temperature;
	int32_t  count;
	int32_t  all_ecd;
	int16_t  angle_dif;
//	int32_t real_angle;
	int16_t  last_ecd;	
}motor_feedback;

//////////////////////////
typedef struct{
	uint16_t shooter_barrel_heat_limit;
	uint16_t shooter_17mm_1_barrel_heat;
	uint16_t shooter_barrel_cooling_value;
	uint8_t  robot_id;
	uint8_t robot_level;
	float Angular_Speed;
}Lower_feedback;

//////////////////////////
typedef struct
{
    uint16_t 	volt;
    uint16_t	power;
    uint16_t	current;
} Super_power_t;


extern  FDCAN_TxFrame_TypeDef   FDCAN1TxFrame;
extern  FDCAN_TxFrame_TypeDef   FDCAN2TxFrame;
extern  FDCAN_TxFrame_TypeDef   FDCAN3TxFrame;
extern motor_feedback Chassis_M3508[6];

/* FDCAN error state tracking struct */
typedef struct
{
  volatile uint32_t bus_off_cnt;        /* Bus-Off event counter         */
  volatile uint32_t error_passive_cnt;  /* Error Passive event counter   */
  volatile uint32_t error_warning_cnt;  /* Error Warning event counter   */
  volatile uint32_t protocol_err_cnt;   /* Protocol error counter        */
  volatile uint32_t last_error_code;    /* Last error code from HAL      */
  volatile uint8_t  is_bus_off;        /* 1 = currently in Bus-Off      */
} FDCAN_ErrorState_t;

extern FDCAN_ErrorState_t g_fdcan_error_state[3];

void CanFD1_FilterConfig(void);
void CanFD2_FilterConfig(void);
void CanFD3_FilterConfig(void);
void bsp_can_init(void);
uint8_t fdcanx_send_data(FDCAN_HandleTypeDef *hfdcan, uint16_t id, uint8_t *data, uint32_t len);
uint8_t fdcanx_send_Motor(FDCAN_HandleTypeDef *hfdcan, uint16_t id, int16_t data1, int16_t data2, int16_t data3, int16_t data4);
void FDCAN_BusHealthCheck(void);


#endif
