#ifndef __DAMIAO_H
#define __DAMIAO_H
#include "Mycan/Mycan.h"
#ifndef PI
	#define PI 3.14159265358979f
#endif
#define Motar_mode 1 // 控制模式：0为MIT模式，1为位置速度模式，2为速度模式
#define P_MIN -3.1415926	 // λ
#define P_MAX 3.1415926	 // λ
#define V_MIN -30	 
#define V_MAX 30	 
#define KP_MIN 0.0	 // Kp
#define KP_MAX 500.0 // Kp
#define KD_MIN 0.0	 // Kd
#define KD_MAX 5.0	 // Kd
#define T_MIN -10	 // ת
#define T_MAX 10	 // ת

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
	int p_int, v_int, t_int;		  
	float position, velocity, torque; 
	float pitch_Target;
	float all_position;
	float all_ecd; 
	int32_t count; 
	float last_ecd;
	float ecd; 
	uint16_t t_mos;
	uint16_t t_rotor;
} dam_struct;

extern dam_struct	Joint1_Yaw1_DM8009;
extern dam_struct	Joint2_Pitch1_DM8009;
extern dam_struct	Joint3_Pitch2_DM8009;
extern dam_struct	Joint4_Roll1_DM4310;
extern dam_struct	Joint5_PitchOrYaw_DM4310;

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
