#include "chassis.h"
#include "Bsp_DBUS/uart_bsp.h"
#include "RS485/RS485.h"
#include "cmsis_os2.h"
#include "SMC/SMC.h"
#include "MPC/MPC.h"
#include "Damiao/damiao.h"
#include "Kinematics/kalman_filter.h"
#include "LESO/LESO.h"
#include <string.h>

Chassis_StructTypeDef Chassis_Structure;//底盘参数结构体
ChassisDef Chassis_mode;
ChassisDef Last_ChassisMode;
uint8_t C_flag = 0;//标志位重新接收
uint32_t Error;
float zero_angle[4];//底盘关节的初始角度偏移
float Change_F_SystemTim = 0;
double Camp_Aim_SystemTim = 0;
float C_TimerCounter = 0;//单位定时器系统时间
double N_SystemTim = 0;//用于和Timer_Set_Angle一起(实际上是使用静态变量为了方便声明全局变量)

void ca(void);
static void RC_Chassis(void);
void Chassis_Init()
{
	Set_Key_Max_Count(10, 2, 1);
	Set_Key_Max_Count(14, 2, 1);
	Set_Key_Max_Count(15, 2, 1);
	Set_Key_Max_Count(9, 2, 1);

	zero_angle[0] = 0.10f;
	zero_angle[1] = 0.20f;
	zero_angle[2] = -0.20f;
	zero_angle[3] = -0.10f;

	memcpy(Chassis_Structure.Set_Angle, zero_angle, sizeof(zero_angle));

	Chassis_Structure.MAX_SPEED = 8000;
	Chassis_Structure.Fast_Factor = 2;
	Chassis_Structure.Slow_Factor = 0.4f;

	Chassis_Structure.Auto_Aim_Camp_SystemTim = &Camp_Aim_SystemTim;
	//将PID结构体连接到底盘结构体指针上
	Chassis_Structure.PID_Structure_Wheel = Chassis_M3508_PID;
	Chassis_Structure.PID_Structure_Camp = Chassis_M3508_PID+4;
	Chassis_Structure.PID_Chassis_Fellow = &Chassis_Fellow_PID;
	Chassis_Structure.PID_joints_SMC = Chassis_Supper;
	Chassis_Structure.SMC_YAW = SMC_YAW_Arm;

//	//PID关节PID位置环初始化
	SMC_Init(Chassis_Structure.PID_joints_SMC,15.5f,18.5f,0,10.0f, 0.04, 0.6, EXPONENT, 0, 0, 0, 0, 0);
	SMC_Init(Chassis_Structure.PID_joints_SMC+1,18,23,0,10.0f, 0.045, 0.6, EXPONENT, 0, 0, 0, 0, 0);
	SMC_Init(Chassis_Structure.PID_joints_SMC+2,18,23,0,10.0f, 0.045, 0.6, EXPONENT, 0, 0, 0, 0, 0);
	SMC_Init(Chassis_Structure.PID_joints_SMC+3,20.0f,23.0f,0,10.0f, 0.04, 0.6, EXPONENT, 0, 0, 0, 0, 0);
	SMC_Init(Chassis_Structure.SMC_YAW,14.0f,160.0f, 0,3, 0.01f, 0.6f, EXPONENT, 0, 0, 0, 0, 0);

	//底盘轮子PID初始化
	float wheel_kp[4] = {12.0f, 12.0f, 10.5f, 10.5f};
	for(int i = 0; i < 4; i++)
		PID_Init(&Chassis_Structure.PID_Structure_Wheel[i], 16000, 0, 0, wheel_kp[i], 0, 0,
		1000,100, 0.0001, 0.001, 2, 0x00);
	for(int i = 0; i < 2; i++)
		PID_Init(&Chassis_Structure.PID_Structure_Camp[i], 16000, 0, 0, 13.0f, 0, 0,
		1000,100, 0.0001, 0.001, 2, 0x00);
	PID_Init(Chassis_Structure.PID_Chassis_Fellow, 10, 0, 0, 18.0f, 0, 1.0f,
	0,0, 0.01, 0.01, 2, 0x52);
	PID_Init(Chassis_Auto_Aim, 5, 0, 0, 5, 0, 0,
	0, 0, 0.0f,0.0f,0.0f,0);
	PID_Init(Chassis_Auto_Aim+1, 5, 0, 0, 5, 0, 0,
	0, 0, 0.0f,0.0f,0.0f,0);

	LESO_Init(&YAW_LESO, 0.55f, 0, 0.02f, 0.2, 1, 0.1f, 0.001);

	MPC_Init(&MPC_Yaw, 15, 3, 1.751700f, 0.101729f, 0.01f, 15.0f, -15.0f, 5.0f,
	             5000.0f, 15.0f, 5000.0f, 1.0f);
	//滤波器初始化
	KalmanCreate(&Chassis_Fellow_Filter, 1.5, 999);
}
uint8_t count;
void Chassis_task()
{
	Chassis_Init();
	while(1){
		Error = hfdcan1.Instance->ECR;
		RC_Chassis();
		if(Infantry_Mode != No_Force_mode)
		{
			//fellow the loop
			static float Fellow_Zero;
			if(Chassis_Structure.DeferredFollowUp)
			{
				Fellow_Zero = get_relative_pos(DM_ARM_Yawjoint.position, 0, PI, -PI);
				KalmanFilter(&Chassis_Fellow_Filter, Fellow_Zero);
				PID_Calculate(Chassis_Structure.PID_Chassis_Fellow, 0, Fellow_Zero);
				Chassis_Structure.Vz = Chassis_Structure.PID_Chassis_Fellow->Output;
			}
			//底盘速度分解
			{
			    float set_speed_aligned[4];
			    Chassis_kinematic(Chassis_Structure.Vx, Chassis_Structure.Vy, Chassis_Structure.Vz, set_speed_aligned);
			    memcpy(Chassis_Structure.Set_Speed, set_speed_aligned, sizeof(set_speed_aligned));
			}
			//关节角度计算
			for(int i = 0; i < 4; i++) {
				SMC_ErrorUpdate_Pos(Chassis_Structure.PID_joints_SMC + i,
					Chassis_Structure.Set_Angle[i],
					DM_Supporting_Wheel[i].position,
					DM_Supporting_Wheel[i].velocity);
				SMC_SmcCalculate(Chassis_Structure.PID_joints_SMC + i);
			}

			//机械臂YAW环
			static float YawOverZero;
			if(Chassis_Structure.Is_Fellow&&!Chassis_Structure.DeferredFollowUp){
				YawOverZero = get_relative_pos(DM_ARM_Yawjoint.position, RX_Data_Ctrl.YAW_Target.float_num, PI, -PI);
				SMC_ErrorUpdate_Pos(Chassis_Structure.SMC_YAW, YawOverZero, 0, RX_Data_Ctrl.Yaw_Speed.float_num);
				SMC_SmcCalculate(Chassis_Structure.SMC_YAW);

			}else{
				if(fabsf(DM_ARM_Yawjoint.position)<0.1f)
					Chassis_Structure.DeferredFollowUp = 0;
				YawOverZero = get_relative_pos(RX_Data_Ctrl.Yaw.float_num, RX_Data_Ctrl.Yaw_Yaw_offest.float_num, PI, -PI);
				SMC_ErrorUpdate_Pos(Chassis_Structure.SMC_YAW, YawOverZero, 0, RX_Data_Ctrl.Yaw_Speed.float_num);
				SMC_SmcCalculate(Chassis_Structure.SMC_YAW);
			}
			//底盘轮子计算
			for(int i = 0; i < 4; i++)
				PID_Calculate(Chassis_Structure.PID_Structure_Wheel + i, Chassis_M3508[i].speed_rpm, Chassis_Structure.Set_Speed[i]);

			//底盘输出
			PID_Calculate(Chassis_Structure.PID_Structure_Camp, Chassis_M3508[4].speed_rpm, -Chassis_Structure.Vc[0]);
			PID_Calculate(Chassis_Structure.PID_Structure_Camp+1, Chassis_M3508[5].speed_rpm, Chassis_Structure.Vc[1]);
			Chassis_Execution();
		}
		//双环
		else
		{
			//CAN驱动输出
			fdcanx_send_Motor(&hfdcan3, 0x200, 0, 0, 0, 0);
			fdcanx_send_Motor(&hfdcan2, 0x200, 0, 0, 0, 0);
			fdcanx_send_Motor(&hfdcan1, 0x200, 0, 0, 0, 0);
		}

		FDCAN_BusHealthCheck();
		osDelay(1);
	}
}
void Chassis_Execution()
{
		if(Chassis_mode == C_Mood&&((N_SystemTim-C_TimerCounter)<850))
		{
			Chassis_Structure.PID_Structure_Wheel->Output = 0;
			(Chassis_Structure.PID_Structure_Wheel+3)->Output = 0;
		}
		Chassis_Power_Limit();
		//CAN切换
		if(Chassis_Structure.Vc[0]>1000||Chassis_Structure.Vc[0]<-1000){
			fdcanx_send_Motor(&hfdcan2, 0x200, Chassis_Structure.PID_Structure_Camp->Output,0,0,0);
			fdcanx_send_Motor(&hfdcan3, 0x200, 0,(Chassis_Structure.PID_Structure_Camp+1)->Output,0,0);
		}else{
			fdcanx_send_Motor(&hfdcan2, 0x200, 0, 0, 0, 0);
			fdcanx_send_Motor(&hfdcan3, 0x200, 0, 0, 0, 0);
		}
		fdcanx_send_Motor(&hfdcan1, 0x200,Chassis_Structure.PID_Structure_Wheel->Output,(Chassis_Structure.PID_Structure_Wheel+1)->Output,
		(Chassis_Structure.PID_Structure_Wheel+2)->Output,(Chassis_Structure.PID_Structure_Wheel+3)->Output);
}

void Chassis_kinematic(float Vx, float Vy, float Vz, float Vchass[4])
{
	static float Vx_t, Vy_t;
	Vx_t = Vx*arm_cos_f32(DM_ARM_Yawjoint.position) - Vy*arm_sin_f32(DM_ARM_Yawjoint.position);
	Vy_t = Vx*arm_sin_f32(DM_ARM_Yawjoint.position) + Vy*arm_cos_f32(DM_ARM_Yawjoint.position);
	Vchass[0]= -(arm_cos_f32(_1_4_PI)*Vx_t + arm_cos_f32(_3_4_PI)*Vy_t + Vz*WHEEL_DISTANCE)/WHEEL_RADIUS/RPM_TO_RAD*19;
	Vchass[1]= (arm_cos_f32(_3_4_PI)*Vx_t + arm_cos_f32(_5_4_PI)*Vy_t + Vz*WHEEL_DISTANCE)/WHEEL_RADIUS/RPM_TO_RAD*19;
	Vchass[2]= (arm_cos_f32(_5_4_PI)*Vx_t + arm_cos_f32(_7_4_PI)*Vy_t + Vz*WHEEL_DISTANCE)/WHEEL_RADIUS/RPM_TO_RAD*19;
	Vchass[3]= -(arm_cos_f32(_7_4_PI)*Vx_t + arm_cos_f32(_1_4_PI)*Vy_t + Vz*WHEEL_DISTANCE)/WHEEL_RADIUS/RPM_TO_RAD*19;
}
float test_T = 0,A=0.8,f=0;
typedef struct {
	FDCAN_HandleTypeDef *can;
	uint16_t id;
} MotorCANMap;

static const MotorCANMap wheel_can[4] = {
	{&hfdcan2, 0x01},
	{&hfdcan2, 0x02},
	{&hfdcan3, 0x03},
	{&hfdcan3, 0x04},
};

static void motor_set_state(dam_struct *motor, FDCAN_HandleTypeDef *hcan, uint16_t id, int enable)
{
	int expected = enable ? 1 : 0;
	if(motor->err > 1) {
		DWT_Delay_us(100);
		Motor_clear(hcan, id);
	} else if(motor->err != expected) {
		DWT_Delay_us(100);
		if(enable) Motor_enable(hcan, id);
		else       Motor_disable(hcan, id);
	}
}

void Damiao_Tx()
{
	while(1)
	{
		if(Infantry_Mode != No_Force_mode)
		{
			//电机使能
			motor_set_state(&DM_ARM_Yawjoint, &hfdcan3, 0x01, 1);
			for(int i = 0; i < 4; i++)
				motor_set_state(&DM_Supporting_Wheel[i], wheel_can[i].can, wheel_can[i].id, 1);

			DWT_Delay_us(100);
			if(Infantry_Mode == Cheak_mode){
				MIT_CtrlMotor(&hfdcan3, 0x01, 0, 0, 0, 0,0);
			}else{
				MIT_CtrlMotor(&hfdcan3, 0x01, 0, 0, 0, 0, Chassis_Structure.SMC_YAW->u);
			}
			
			DWT_Delay_us(100);
			MIT_CtrlMotor(&hfdcan2, 0x01, 0, 0, 0, 0, (Chassis_Structure.PID_joints_SMC)->u);
			MIT_CtrlMotor(&hfdcan3, 0x04, 0, 0, 0, 0, (Chassis_Structure.PID_joints_SMC + 3)->u);

			DWT_Delay_us(100);
			MIT_CtrlMotor(&hfdcan2, 0x02, 0, 0, 0, 0, (Chassis_Structure.PID_joints_SMC + 1)->u);
			MIT_CtrlMotor(&hfdcan3, 0x03, 0, 0, 0, 0, (Chassis_Structure.PID_joints_SMC + 2)->u);
			DWT_Delay_us(100);

		}
		else
		{
			//电机失能
			motor_set_state(&DM_ARM_Yawjoint, &hfdcan3, 0x01, 0);
			for(int i = 0; i < 4; i++)
				motor_set_state(&DM_Supporting_Wheel[i], wheel_can[i].can, wheel_can[i].id, 0);

			MIT_CtrlMotor(&hfdcan3, 0x01, 0, 0, 0, 0, 0);
			DWT_Delay_us(100);
			MIT_CtrlMotor(&hfdcan2, 0x01, 0, 0, 0, 0, 0);
			MIT_CtrlMotor(&hfdcan3, 0x04, 0, 0, 0, 0, 0);
			DWT_Delay_us(100);
			MIT_CtrlMotor(&hfdcan2, 0x02, 0, 0, 0, 0, 0);
			MIT_CtrlMotor(&hfdcan3, 0x03, 0, 0, 0, 0, 0);
			DWT_Delay_us(100);
		}
		osDelay(1);
	}
}

static inline void set_angle_offset(float o0, float o1, float o2, float o3)
{
	Chassis_Structure.Set_Angle[0] = zero_angle[0] + o0;
	Chassis_Structure.Set_Angle[1] = zero_angle[1] + o1;
	Chassis_Structure.Set_Angle[2] = zero_angle[2] + o2;
	Chassis_Structure.Set_Angle[3] = zero_angle[3] + o3;
}

static void RC_Chassis(void)
{
	if(Infantry_Mode != No_Force_mode)
	{

		if(Chassis_Structure.Is_Fellow == 0x10 && Chassis_Structure.last_Fellow == 0)
		{//接收延迟启动
			Chassis_Structure.DeferredFollowUp = 1;
		}
		Chassis_Structure.last_Fellow = Chassis_Structure.Is_Fellow;
		if(Infantry_Mode == Separation_mode)
		{
			Chassis_Structure.Vx = rc_ctrl.rc.ch[0]/220.0f;//底盘速度x轴，限制3m/s
			Chassis_Structure.Vy = rc_ctrl.rc.ch[1]/220.0f;//底盘速度y轴，限制3m/s
			Chassis_Structure.Vz = rc_ctrl.rc.ch[4]/110.0f;//底盘速度z轴，限制3m/s
			Chassis_Structure.DeferredFollowUp = 0;
		}
		else if(Infantry_Mode == Follow_mode)
		{
			Chassis_Structure.Vx = rc_ctrl.rc.ch[0]/220.0f;//底盘速度x轴，限制3m/s
			Chassis_Structure.Vy = rc_ctrl.rc.ch[1]/220.0f;//底盘速度y轴，限制3m/s
			Chassis_Structure.Vz = rc_ctrl.rc.ch[2]/220.0f;
		}
		else if(Infantry_Mode == PC_Control)
		{
			//键盘控制底盘(方向由 Other_Flag 控制)
			float dir = ((RX_Data_Ctrl.Other_Flag & 0x01) == 0) ? 1.0f : -1.0f;
			if(IF_KEY_PRESSED_W)
				Chassis_Structure.Vy = 1.5f * dir;
			else if(IF_KEY_PRESSED_S)
				Chassis_Structure.Vy = -1.5f * dir;
			else
				Chassis_Structure.Vy = 0;
			if(IF_KEY_PRESSED_A)
				Chassis_Structure.Vx = -1.2f * dir;
			else if(IF_KEY_PRESSED_D)
				Chassis_Structure.Vx = 1.2f * dir;
			else
				Chassis_Structure.Vx = 0;
			if(Chassis_Structure.Is_Fellow){
				Chassis_Structure.Vz = rc_ctrl.mouse.x/30.0;
			}else if(IF_KEY_PRESSED_SHIFT){
				Chassis_Structure.Vz = 6.0f;
			}else{
				Chassis_Structure.Vz = 0.0f;
			}

			if(IF_KEY_PRESSED_SHIFT)
			{	//shift加速倍率
				Chassis_Structure.Vx *= Chassis_Structure.Fast_Factor;
				Chassis_Structure.Vy *= Chassis_Structure.Fast_Factor;
			}
			if(IF_KEY_PRESSED_CTRL)
			{	//ctrl减速倍率
				Chassis_Structure.Vx *= Chassis_Structure.Slow_Factor;
				Chassis_Structure.Vy *= Chassis_Structure.Slow_Factor;
			}
			zero_angle[1] = 0.20f;
			zero_angle[2] = -0.20f;
		}
		else if(Infantry_Mode == Cheak_mode)
		{
			zero_angle[1] = 0.05f;
			zero_angle[2] = -0.05f;
			Chassis_Structure.Vx = rc_ctrl.rc.ch[0]/220.0f;//底盘速度x轴，限制3m/s
			Chassis_Structure.Vy = rc_ctrl.rc.ch[1]/220.0f;//底盘速度y轴，限制3m/s
			Chassis_Structure.Vz = rc_ctrl.rc.ch[4]/110.0f;//底盘速度z轴，限制3m/s

		}
		Chassis_ModeCtrl();
	}
	else
	{
		zero_angle[1] = 0.20f;
		zero_angle[2] = -0.20f;
		Chassis_Structure.DeferredFollowUp = 0;
		Chassis_Structure.Vx = 0;
		Chassis_Structure.Vy = 0;
		Chassis_Structure.Vz = 0;
		Chassis_Structure.Vc[0] = 0;
		Chassis_Structure.Vc[1] = 0;
	}
}

void Chassis_ModeCtrl()
{
	switch(Chassis_mode)
	{
		case Track_Mood:
			//履带模式底盘方位
			if(Chassis_Structure.Vy>0.1f){
				Chassis_Structure.Vc[0] = 3000;
				Chassis_Structure.Vc[1] = 3000;
			}else if(Chassis_Structure.Vy<-0.1f){
				Chassis_Structure.Vc[0] = -3000;
				Chassis_Structure.Vc[1] = -3000;
			}else if(Chassis_Structure.Vz > 0.1f){
				Chassis_Structure.Vc[0] = -3000;
				Chassis_Structure.Vc[1] = 3000;
			}else if(Chassis_Structure.Vz < -0.1f){
				Chassis_Structure.Vc[0] = 3000;
				Chassis_Structure.Vc[1] = -3000;
			}
			else{
				Chassis_Structure.Vc[0] = 0;
				Chassis_Structure.Vc[1] = 0;
			}
			set_angle_offset(-1.50f, -0.25f, 0.25f, 1.50f);
			if(Infantry_Mode == PC_Control&&(!IF_MOUSE_PRESSED_LEFT)){
				Chassis_Structure.Vz = rc_ctrl.mouse.x/100.0f;
			}
			else if(Infantry_Mode == PC_Control)
			{
				Chassis_Structure.Vz = 0;
			}
			break;
		case C_Mood:
			//履带模式速度限制
			Chassis_Structure.Vy = 1.5f;
			Chassis_Structure.Vc[0] = 6600;
			Chassis_Structure.Vc[1] = 6600;
			Chassis_Structure.Vz = 0;
			ca();
			if(Infantry_Mode == PC_Control&&(!IF_MOUSE_PRESSED_LEFT)){
				Chassis_Structure.Vz = rc_ctrl.mouse.x/100.0f;
			}
			break;
		case Chassis_Normal_Mood:
			// Control mode is inactive

			Chassis_Structure.Vc[0] = 0;
			Chassis_Structure.Vc[1] = 0;
			C_TimerCounter = DWT_GetTimeline_ms(); // Record current time
			// Reset angles to zero
			// Reset angles to zero
			set_angle_offset(0, 0, 0, 0);

			break;
		case Dipa_mode: // Control mode
			// Set vertical velocity based on RC input
			if(Chassis_Structure.Vy>0.1f){
				Chassis_Structure.Vc[0] = 3000;
				Chassis_Structure.Vc[1] = 3000;
			}else if(Chassis_Structure.Vy<-0.1){	
				Chassis_Structure.Vc[0] = -3000;
				Chassis_Structure.Vc[1] = -3000;
			}else{
				Chassis_Structure.Vc[0] = 0;
				Chassis_Structure.Vc[1] = 0;
			}
			if(IF_MOUSE_PRESSED_RIGH&&IF_KEY_PRESSED_CTRL){
				set_angle_offset(1.40f, -0.25f, 0.25f, -1.40f);
			}else{
				set_angle_offset(-1.5f, 0.0f, 0.0f, 1.5f);
			}
			break;
		case Padi_mode:
			set_angle_offset(-1.50f, 1.0f, -1.0f, 1.50f);
			// Set vertical velocity based on RC input
			if(rc_ctrl.rc.ch[1] > 10){
				Chassis_Structure.Vc[0] = 3000;
				Chassis_Structure.Vc[1] = 3000;
			}else if(rc_ctrl.rc.ch[1] < -10){
				Chassis_Structure.Vc[0] = -3000;
				Chassis_Structure.Vc[1] = -3000;
			}else{
				Chassis_Structure.Vc[0] = 0;
				Chassis_Structure.Vc[1] = 0;
			}
			break;
	}
}
//底盘角度0.18 0 0 0.1
//左前角度-1.65 -0.25 0.285 1.5
//右后支腿角度 ~ 1.2 -1,2 ~
//需要重新上电
void ca(void)
{
	if(C_flag == 0)
	{
		C_TimerCounter = DWT_GetTimeline_ms();
		C_flag = 1;
	}
	else
	{
		float set_angle_aligned[4];
		memcpy(set_angle_aligned, Chassis_Structure.Set_Angle, sizeof(set_angle_aligned));
		Timer_Set_Angle(C_TimerCounter, 50, set_angle_aligned, zero_angle[0]-1.60f, zero_angle[1] + 1.2f, zero_angle[2]-1.2f, zero_angle[3] + 1.60f);
		Timer_Set_Angle(C_TimerCounter, 850, set_angle_aligned, zero_angle[0]-1.60f, zero_angle[1]-0.20f,  zero_angle[2]+0.20f, zero_angle[3] + 1.6f);
		Timer_Set_Angle(C_TimerCounter, 1000, set_angle_aligned, zero_angle[0]-1.0f, zero_angle[1]-0.20f, zero_angle[2]+ 0.20f,  zero_angle[3] + 1.0f);
		Timer_Set_Angle(C_TimerCounter, 1200, set_angle_aligned, zero_angle[0]+0.9f, zero_angle[1]-0.30f, zero_angle[2]+ 0.30f, zero_angle[3] - 0.9f);
		Timer_Set_Angle(C_TimerCounter, 1400, set_angle_aligned, zero_angle[0]-0.0f, zero_angle[1]-0.30f, zero_angle[2]+ 0.30f, zero_angle[3] + 0.0f);
		memcpy(Chassis_Structure.Set_Angle, set_angle_aligned, sizeof(set_angle_aligned));

	}
}

 /**
  * @brief  通过计时设定角度
  * @param  F_SystemTim   起始系统时间
  * @param	TIM			  设定时间ms
  * @param	angleSet	  角度设定指针
  * @param  angle1...     位置给定
  */
uint8_t Timer_Set_Angle(double F_SystemTim, float TIM, float* angleSet, float angle1, float angle2, float angle3, float angle4)
{
	N_SystemTim = DWT_GetTimeline_ms();
	double Temp = N_SystemTim - F_SystemTim ;
	if(Temp >= TIM&& Temp<TIM+50)
	{
		*angleSet = angle1;
		*(angleSet+1) = angle2;
		*(angleSet+2) = angle3;
		*(angleSet+3) = angle4;
		return HAL_OK;
	}
	return 0;
}
 /**
  * @brief  通过计时设定执行某种动作
  * @param  F_SystemTim   起始系统时间
  * @param	TIM			  设定时间ms
  */
uint8_t Timer_Wait_sport(double F_SystemTim, float TIM)
{
	static double W_SystemTim = 0;
	W_SystemTim = DWT_GetTimeline_ms();
	double Temp = W_SystemTim - F_SystemTim ;
	if(Temp >= TIM&& Temp<TIM+50)
	{
		return 1;
	}
	return 0;
}
//功率限制参数
float warning_energy = WARNING_ENERGY;
float error_energy	 = ERROR_ENERGY;
// 功率参数(参考值)
float TORQUE_COEFFICIENT = 1.99688994e-6f;  	// (20/16384)*(0.3)*(187/3591)/9.55
float K1 = 1.23e-07f;  					   	// 转矩平方系数(k1)
float K2 = 1.453e-07f; 						// 转速平方系数(k2)
float CONSTANT = 4.081f; 					// 常数
void Chassis_Power_Limit(void)
{
	static float initial_give_power[6];
	static float scaled_give_power[6];
	static float power_scale = 1.0f;
	const float chassis_max_power = 120.0f;
	float initial_total_power = 0;
	for (uint8_t i = 0; i < 6; i++) // 首先获取所有初始功率和总功率
	{
		initial_give_power[i] = TORQUE_COEFFICIENT * Chassis_Structure.PID_Structure_Wheel[i].Output * Chassis_M3508[i].speed_rpm +
								K2 * Chassis_M3508[i].speed_rpm * Chassis_M3508[i].speed_rpm + CONSTANT +
								K1 * Chassis_Structure.PID_Structure_Wheel[i].Output * Chassis_Structure.PID_Structure_Wheel[i].Output;
		if (initial_give_power[i]  < 0) // 电机的输出功率，瞬时值
			continue;
		else
		{
			initial_total_power += initial_give_power[i];
		}
	}
	// 总功率超出限定功率值，需要进行功率限制
	if (initial_total_power > chassis_max_power)
	{
		power_scale = chassis_max_power / initial_total_power;

		for (uint8_t i = 0; i < 6; i++)
		{
			scaled_give_power[i] = initial_give_power[i] * power_scale;

			if (scaled_give_power[i] < 0)
				continue;

			// 解一元二次方程：K1*I^2 + b*I + c = 0
			float b = TORQUE_COEFFICIENT * Chassis_M3508[i].speed_rpm;
			float c = K2 * Chassis_M3508[i].speed_rpm * Chassis_M3508[i].speed_rpm
					+ CONSTANT - scaled_give_power[i];
			float delta = b * b - 4 * K1 * c;

			if (delta < 0.0f)
				continue;

			float temp;
			if (Chassis_Structure.PID_Structure_Wheel[i].Output > 0)
			{
				temp = (-b + sqrtf(delta)) / (2.0f * K1);
				if (temp > 16000.0f)
					Chassis_Structure.PID_Structure_Wheel[i].Output = 16000.0f;
				else
					Chassis_Structure.PID_Structure_Wheel[i].Output = temp;
			}
			else
			{
				temp = (-b - sqrtf(delta)) / (2.0f * K1);
				if (temp < -16000.0f)
					Chassis_Structure.PID_Structure_Wheel[i].Output = -16000.0f;
				else
					Chassis_Structure.PID_Structure_Wheel[i].Output = temp;
			}
		}
	}
	Chassis_Structure.MAX_SPEED = 7800;
}
/**
 * @brief 角度环绕处理函数（使用 MIN / MAX 边界）
 * @param angle       当前角度值
 * @param Target      目标角度值
 * @param MAX_Encoder 角度上限值（一圈范围）
 * @param MIN_Encoder 角度下限值（一圈范围）
 * @return            计算处理后的最短路径差（带符号）
 */
float get_relative_pos(float angle, float Target,
                       float MAX_Encoder, float MIN_Encoder)
{
    float range = MAX_Encoder - MIN_Encoder;   // 一圈范围
    float diff = Target - angle;

    // 将误差限制在半个周期内防止绕远路
    if (diff > range * 0.5f) {
        diff -= range;
    } else if (diff < -range * 0.5f) {
        diff += range;
    }

    return diff;
}

/**
 * @brief 将数值约束到 [min, max) 区间（循环）
 * @param val  输入值
 * @param min  区间下限
 * @param max  区间上限（不包含，循环后落在此边界）
 * @return 约束到 [min, max) 的值
 */
float wrap_to_range(float val, float min, float max)
{
    float range = max - min;
    if (range <= 0.0f) return min;
    val = fmodf(val - min, range);
    if (val < 0.0f) val += range;
    return val + min;
}

float get_yaw_error_dualzero(float angle, float offset)
{
    // 备选目标点
    float t1 = -offset;
    float t2 = (float)PI - offset;

    // 归一到 [-PI, PI]
    t1 = wrap_to_range(t1, -PI, PI);
    t2 = wrap_to_range(t2, -PI, PI);

    // 计算环绕误差
    float e1 = get_relative_pos(angle, t1, PI, -PI);  // 确保 get_relative_pos 支持 MAX/MIN
    float e2 = get_relative_pos(angle, t2, PI, -PI);

    // 选择最短路径
    return (fabsf(e1) <= fabsf(e2)) ? e1 : e2;
}

