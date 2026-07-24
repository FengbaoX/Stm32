#ifndef _ARM_H_
#define _ARM_H_

#include "SMC/SMC.h"
#include "Controller/controller.h"
#include <stdbool.h>

#define GM2006_ECD_TO_Angle  2.130537687641356e-5f
#define GM2006_RPM_TO_Speed  0.0029088842592593f

//setleftpos1 -2.28408, 0.37403, -0.241717, -2.7230, -1.157206
//setleftpos2 -2.20311, 0.961234, -0.10869, -2.91903, -1.14843
//setleftpos3 -2.20183, 0.743087, -0.635948, -2.81131, -1.190012

//setrightpos1 1.96779, 0.90314, -0.29814,  2.73090, 1.74162
//setrightpos2 2.21965, 0.96584, -0.12150,  2.98289, 1.52571
//setrightpos3 2.20556, 0.90529, -0.63425,  -3.1287, 1.61116


typedef enum {
    JOINT1 = 0,
    JOINT2,
    JOINT3,
    JOINT4,
    JOINT5,
    JOINT6,
    JOINT_NUM
} JointID;

typedef enum {
    Left_Save = 0, Right_Save, Catch_Left, Catch_Right,
    Unload_Left, Unload_Right, Set1_Object, Set2_Object,
    Unload, Normal_Mode, Stop
} One_KeyDef;

typedef struct {
    float pos_min;
    float pos_max;
    float spd_default;
} JointConfig;

// 整合后的单关节状态结构体
typedef struct {
    float position;       // 实际位置反馈
    float velocity;       // 实际速度反馈
    float target_pos;     // 插值后的目标位置
    float set_pos;        // 最终目标设定位置
    float offset;         // 位置偏移
    float spd_set;        // 设定速度
} Joint_State_t;

typedef struct {
    Joint_State_t joints[JOINT_NUM];
    
    float zhuazi_Angle_offest[2];
    float zhuazi_angle;
	uint8_t zhuazishut;
	int32_t Roll_Offest;
    float Yaw_offest;
    float Gimbal_YawTarget;
	float Gimbal_YawOffest;
	float Gimbal_Pitch_T;
	uint8_t Arm_perferFlag;
    SMC* joint_SMCStructure;
	SMC* Gimbal_SMCStructure;
    PID_t* Roll_GM2006;
} ARM_StructTypeDef;

typedef struct {
    uint8_t Arm_Ready;
    uint8_t Arm_OverLimit;
    uint8_t Dead_flag;
    uint8_t Arm_OverSpeed;
} Arm_StuasDef;

extern ARM_StructTypeDef arm_ctrl;
extern Arm_StuasDef arm_staus;
extern float Min_limit_Arm[JOINT_NUM];
extern float Max_limit_Arm[JOINT_NUM];

void Arm_Task(void * argument);
void SET_Angle(float* angleSet, float joint1, float joint2, float joint3, float joint4, float joint5, float joint6);
void SET_Angle_OneKey(float* temp);
uint8_t Angle_Point_Change(float* temp);

#endif
