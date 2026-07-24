/* robot_kinematics.h */
#ifndef ROBOT_KINEMATICS_H
#define ROBOT_KINEMATICS_H

#include <math.h>
#include <stdint.h>
#include <stdbool.h>
/* 定义结构体 */
typedef struct {
    float angle[3];   /* 关节2角度 (弧度) */
    float x;        /* 末端X位置 */
    float y;        /* 末端Y位置 */
    float z;        /* 末端Z位置 */
} RobotSolution;
typedef struct {
	RobotSolution connection1;//正逆解临时存储变量
	RobotSolution connection2;//正逆解临时存储变量
	uint8_t X_InvFlag;
	uint8_t A_InvFlag;
	float IN_Yaw;
	float IN_Pitch;
	float IN_Roll;
  float Angle1;   /* 正解关节1角度 (弧度) */
  float Angle2;   /* 正解关节2角度 (弧度) */
  float Angle3;   /* 正解关节3角度 (弧度) */
	float Angle4;   /* 正解关节4角度 (弧度) */
	float Angle5;   /* 正解关节5角度 (弧度) */
	float Angle6;   /* 正解关节6角度 (弧度) */
  float X;        /* 正解末端X位置 */
  float Y;        /* 正解末端Y位置 */
  float Z;        /* 正解末端Z位置 */
	float T_X;	    //目标末端位移
	float T_Y;
	float T_Z;
	float T_Yaw_D;        	/* 目标末端yaw轴姿态 */
  float T_Pitch_D;        /* 目标末端pitch轴姿态 */
  float T_Roll_D;         /* 目标末端roll轴姿态 */
	
} Robo_Target;
/* 定义机械臂参数 */
/* 使用DSP库定义常量 */
#ifndef M_PI
#define M_PI		3.14159265358979323846f
#endif

#ifndef M_PI_2
#define M_PI_2		1.57079632679489661923f
#endif

#define L2	37.0f
#define L1	41.0f
#define Dater_D	20.686f
#define Pitch_offest 2.740167f

extern RobotSolution inverse_Angle[2];
extern RobotSolution inverse_PreAngle[2];
extern Robo_Target Arm_Kinematic;
/* 函数声明 */
int ik_solve(float yaw, float pitch, float roll, float q1[3], float q2[3], float eps_sing);
int forward_ik(float angle1, float angle2, float angle3, float* X, float* Y, float* Z);
int ik_solve_geometric(float X, float Y, float Z, float q1[3], float q2[3],float eps_sing);
void Robo_Kinematic_Init(Robo_Target* TT, float X, float Y, float Z, float YAW, float PITCH, float ROLL);
void ARM_Kinematics(void);
void ARM_Kinematics_PC(void);
#endif /* ROBOT_KINEMATICS_H */
