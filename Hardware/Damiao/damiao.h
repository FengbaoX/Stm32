#ifndef __DAMIAO_H
#define __DAMIAO_H
#include "Mycan/Mycan.h"
//#define PI 3.14159265358979f
#define Motar_mode 1 // 电机模式: 0=IMT模式 1=位置速度模式 2=速度模式
#define P_MIN -3.1415926	 // 位置最小值
#define P_MAX 3.1415926	 // 位置最大值
#define V_MIN -30	 // 速度最小值
#define V_MAX 30	 // 速度最大值
#define KP_MIN 0.0	 // Kp最小值
#define KP_MAX 500.0 // Kp最大值
#define KD_MIN 0.0	 // Kd最小值
#define KD_MAX 5.0	 // Kd最大值
#define T_MIN -10	 // 扭矩最大值
#define T_MAX 10	 // 扭矩最小值

#define DM_get_motor_measure(ptr, Data, p_lim, v_lim, t_lim)    \
{                                                               \
	ptr.err = (Data[0] >> 4);                              	\
	ptr.p_int = (Data[1] << 8) | Data[2];         	\
	ptr.v_int = (Data[3] << 4) | (Data[4] >> 4);  	\
	ptr.t_int = ((Data[4] & 0xF) << 8) | Data[5]; 	\
	ptr.position = uint_to_float(ptr.p_int, -p_lim, p_lim, 16); \
	ptr.velocity = uint_to_float(ptr.v_int, -v_lim, v_lim, 12); \
	ptr.torque = uint_to_float(ptr.t_int, -t_lim, t_lim, 12);   \
	ptr.t_mos = (uint16_t)(Data[6]);                         	\
	ptr.t_rotor = (uint16_t)(Data[7]);                       	\
}

typedef struct
{
	int err;
	int p_int, v_int, t_int;		  // 可根据电机型号修改，读取原始的位置、速度、扭矩
	float position, velocity, torque; // 转换后的位置、速度、扭矩进行存储
	float pitch_Target;
	float all_position;
	float all_ecd; // 累计编码器值(总值)
	int32_t count; // 累计编码器圈数
	float last_ecd;
	float ecd; // 编码器值(当前值)
	uint16_t t_mos;
	uint16_t t_rotor;
} dam_struct;

extern dam_struct DM_Supporting_Wheel[4];
extern dam_struct DM_ARM_Yawjoint;

void Motor_enable(FDCAN_HandleTypeDef *hcanx, uint16_t CAN_DAM_ID);
void Motor_disable(FDCAN_HandleTypeDef *hcanx, uint16_t CAN_DAM_ID);
void Motor_Save_zero(FDCAN_HandleTypeDef *hcanx, uint16_t CAN_DAM_ID);
void Motor_clear(FDCAN_HandleTypeDef *hcanx, uint16_t CAN_DAM_ID);
float uint_to_float(int x_int, float x_min, float x_max, int bits);
int float_to_uint(float x, float x_min, float x_max, int bits);
void MIT_CtrlMotor(FDCAN_HandleTypeDef *hcan, uint16_t id, float _pos, float _vel, float _KP, float _KD, float _torq);
void PosSpeed_CtrlMotor(FDCAN_HandleTypeDef *hcan, uint16_t id, float _pos, float _vel);
void Speed_CtrlMotor(FDCAN_HandleTypeDef *hcan, uint16_t ID, float _vel);
#endif
