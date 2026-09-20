#ifndef _CHASSIS_H_
#define _CHASSIS_H_
#include "main.h"
#include "Controller/controller.h"
#include "SMC/SMC.h"
#define WHEEL_DISTANCE      0.214f 
#define WHEEL_RADIUS        0.077f    // 轮子半径(米)
#define RPM_TO_RAD			0.10472f
#define _1_4_PI	0.785398f
#define _3_4_PI	2.356194f
#define _5_4_PI	3.926991f
#define _7_4_PI	5.497787f
#define WARNING_ENERGY 50
#define ERROR_ENERGY 10
typedef struct __attribute__((packed)) chassis
{
	float Vx;
	float Vy;
	float Vz;
	float Vc[2];
	float Slow_Factor;//慢速倍率 pc控制模式
	float Fast_Factor;//快速倍率 pc控制模式
	float Set_Speed[4];//轮子速度设定
	float Set_Angle[4];//关节角度设定
	uint8_t DeferredFollowUp;//延迟跟随的标志
	uint8_t last_Fellow;
	uint8_t Is_Fellow;
	uint8_t Camp_Flag;
	uint16_t MAX_SPEED;//最大速度
	float TAngle_Yaw;
	double* Auto_Aim_Camp_SystemTim;
	PID_t* PID_Structure_Wheel;//轮子pid结构体指针
	PID_t* PID_Structure_Camp;//履带pid结构体指针
	PID_t* PID_Chassis_Fellow;
	SMC* SMC_YAW;
	SMC* PID_joints_SMC;

}Chassis_StructTypeDef;

typedef enum
{
	Chassis_Normal_Mood,
	Track_Mood,
	C_Mood,
	Dipa_mode,//底盘模式
	Padi_mode,
}ChassisDef;

uint8_t Timer_Set_Angle(double F_SystemTim, float TIM, float* angleSet, float angle1, float angle2, float angle3, float angle4);
uint8_t Timer_Wait_sport(double F_SystemTim, float TIM);
void Chassis_Init(void);
void Chassis_task(void);
void Chassis_Power_Limit(void);
void Chassis_Execution(void);
void Damiao_Tx(void);
void Chassis_ModeCtrl(void);
void Chassis_kinematic(float Vx, float Vy, float Vz, float Vchass[4]);
float get_relative_pos(float angle, float Target,
                       float MAX_Encoder, float MIN_Encoder);
float wrap_to_range(float val, float min, float max);
float get_yaw_error_dualzero(float angle, float offset);

extern Chassis_StructTypeDef Chassis_Structure;
extern ChassisDef Chassis_mode;
#endif


