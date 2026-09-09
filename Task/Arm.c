#include "Arm.h"
#include "RS485/RS485.h"
#include "IMU_Task.h"
#include "Bsp_DBUS/uart_bsp.h"
#include "Kinematics/Kinematic.h"
#include "DIY_Remote/DIY_Remote.h"
#include "MYarm_math.h"
#include "arm_hw_driver.h"

ARM_StructTypeDef arm_ctrl;
Arm_StuasDef arm_staus;
float ERRor_Roll[2] = {0};
float ERRor_Gimbal_Yaw;
float One_key_Time;
float SET_OneKey_Myready_left[6] = {1.85f, 0.70f, -0.20f,  3.0f, 1.611f, 0.30f};
float SET_OneKey_MyUp_left[6] = {2.20f, 0.77f, -0.65f,  3.1f, 1.611f, 0.30f};
float SET_OneKey_MySet_left[6] = {2.15f, 0.77f, -0.20f,  3.0f, 1.611f, 0.30f};

float SET_OneKey_Myready_Right[6] = {-1.85f, 0.803, -0.20f, -3.14f, -1.611f, -0.50f};
float SET_OneKey_MyUp_Right[6] = {-2.25f, 0.85f, -0.65f, -3.14f, -1.611f, -0.50f};
float SET_OneKey_MySet_Right[6] = {-2.23f, 0.85f, -0.20f, -3.14f, -1.611f, -0.50f};

float Mouse_key_MySet[6][6] ={
{-0.370426774, 1.08671689, -1.47885084, 0, -0.370421231, -2.09387},
{-0.392725468, 0.948610544, -0.948475838, 0, -0.392730951, -1.04720759},
{0, 0.867974639, -0.700932741, 0, 0, 0},
{0.392725348, 0.948610544, -0.948475838, 0, 0.392730772, 1.04719758},
{0.392725348, 1.02150083, -1.42264402, 0, 0.392730772, 2.09438252},
{0, 1.04248512, -1.69037199, 0, 0, -3.14134097}
};
float Mouse_key_MyUp[6][6] ={
{-0.463932037, 1.1332916, -1.70522833, 0, -0.463937521, -2.09386349},
{-0.463932037, 0.998523951, -0.851970553, 0, -0.463937521, -1.04719627},
{0, 1.01015925, -0.42353487, 0, 0, 0},
{0.463931918, 0.998523951, -0.851970553, 0, 0.463937372, 1.04719615},
{0.463931918, 1.1332916, -1.70522833, 0, 0.463937372, 2.09438372},
{0, 1.07893968, -1.79071164, 0, 0, -3.14134097}
};

uint8_t One_key_Flag;

static void Arm_status_Ctrl(void);

JointConfig joint_configs[JOINT_NUM] = {
    [JOINT1] = {-10.5f, 16.1f,  2.0f},
    [JOINT2] = {-0.30f, 1.144f, 1.5f},
    [JOINT3] = {-10.0f, 0.213f, 10.0f},
    [JOINT4] = {-1.7f,  1.8f,   10.0f},
    [JOINT5] = {-3.1f,  3.1f,   10.0f},
    [JOINT6] = {-2.13f, 2.33f,  10.0f},
};

float Min_limit_Arm[JOINT_NUM] = {-6.28f, 0.0f, -1.95f, -3.3f, -2.8f, -6.3f};
float Max_limit_Arm[JOINT_NUM] = {6.28f, 1.25f, 0.0f, 3.3f, 2.8f, 6.3f};

static void RC_ARMctrl(void);

void Arm_Init() {
	Chassis_mode = Chassis_Normal_Mood;
	Set_Key_Max_Count(6, 2, 1);//Q
  	Set_Key_Max_Count(8, 3, 1);//R
	Set_Key_Max_Count(10, 2, 1);//G
	Set_Key_Max_Count(14, 2, 1);//V
	Set_Key_Max_Count(13, 2, 1);//V
	Set_Key_Max_Count(15, 2, 1);//B
	Set_Key_Max_Count(9, 2, 1);//F
	Set_Key_Max_Count(11, 2, 1);//Z
	Set_Key_Max_Count(12, 3, 1);//X
//	Set_Key_Max_Count(9, 2, 1);
    arm_ctrl.zhuazi_angle = 0;
    for (int i = 0; i < JOINT_NUM; i++) {
        arm_ctrl.joints[i].spd_set = (i <= 6) ? 0.5f : 0.0f;
        arm_ctrl.joints[i].target_pos = 0;
        arm_ctrl.joints[i].set_pos = 0;
    }

    arm_ctrl.zhuazi_Angle_offest[0] = 0;
    arm_ctrl.zhuazi_Angle_offest[1] = 0;
	arm_ctrl.Gimbal_YawTarget = 0;

    arm_ctrl.joint_SMCStructure = Chassis_joints;
    arm_ctrl.Roll_GM2006 = PID_GM2006;
    arm_ctrl.Gimbal_SMCStructure = &Gimbal_SMC;
    SMC_Init(arm_ctrl.joint_SMCStructure,   300.0f, 200.0f, 0, 9, 0.001f, 0.6f, EXPONENT, 0, 0, 0, 0, 0);
    SMC_Init(arm_ctrl.joint_SMCStructure+1, 180.0f, 120.0f, 0, 9, 0.005f, 0.6f, EXPONENT, 0, 0, 0, 0, 0);
    SMC_Init(arm_ctrl.joint_SMCStructure+2, 200.0f, 500.0f, 0, 9, 0.0001f, 0.6f, EXPONENT, 0, 0, 0, 0, 0);
    SMC_Init(arm_ctrl.joint_SMCStructure+3, 15.0f,  200.0f,  0, 6, 0.005f, 0.6f, EXPONENT, 0, 0, 0, 0, 0);
    SMC_Init(arm_ctrl.joint_SMCStructure+4, 600.0f,  36.0f,  0, 6, 0.001f, 0.6f, EXPONENT, 0, 0, 0, 0, 0);
	//云台
	SMC_Init(arm_ctrl.Gimbal_SMCStructure, 50.0f,  500.0f,  0, 25000, 0.001f, 0.6f, EXPONENT, 0, 0, 0, 0, 0);

    PID_Init(arm_ctrl.Roll_GM2006,   10000, 0, 0, 20.0f,   0, 0, 0, 0, 0.005, 0.005, 2, 0x15);
    PID_Init(arm_ctrl.Roll_GM2006+1, 10000, 0, 0, 1500.0f, 0, 0, 0, 0, 0.005, 0.005, 2, 0x15);
}
int gm2006_ecd;
void Arm_update(void) {

    arm_ctrl.joints[1].position = Joint2_Pitch1_DM8009.position;
    arm_ctrl.joints[1].velocity = Joint2_Pitch1_DM8009.velocity;

    arm_ctrl.joints[2].position = Joint3_Pitch2_DM8009.position;
    arm_ctrl.joints[2].velocity = Joint3_Pitch2_DM8009.velocity;

    arm_ctrl.joints[3].position = Joint4_Roll1_DM4310.position;
    arm_ctrl.joints[3].velocity = Joint4_Roll1_DM4310.velocity;

    arm_ctrl.joints[4].position = Joint5_PitchOrYaw_DM4310.position;
    arm_ctrl.joints[4].velocity = Joint5_PitchOrYaw_DM4310.velocity;

    gm2006_ecd = ((Joint6_Roll_MG2006.all_ecd+arm_ctrl.Roll_Offest)%(int32_t)MG2006_ENCODER_RES);
    arm_ctrl.joints[5].position = (float)gm2006_ecd * GM2006_ECD_TO_Angle;
}

void Arm_Task(void *argument) {
    osDelay(50);
    Arm_Init();

    for(;;) {
			Arm_update();
			Arm_status_Ctrl();

			if (Infantry_Mode != No_Force_mode) {
					RC_ARMctrl();
					joint_trajectory_interpolation();
					
					// 数组化处理前 3 个关节
					for (int i = 0; i <= 2; i++) {
							SMC_ErrorUpdate_Pos(arm_ctrl.joint_SMCStructure + i, 
																	arm_ctrl.joints[i].target_pos, 
																	arm_ctrl.joints[i].position, 
																	arm_ctrl.joints[i].velocity);
							SMC_SmcCalculate(arm_ctrl.joint_SMCStructure + i);
					}

					// 关节4 (含过零处理)
					ERRor_Roll[0] = get_relative_pos(arm_ctrl.joints[3].target_pos, arm_ctrl.joints[3].position, PI, -PI);
					SMC_ErrorUpdate_Pos(arm_ctrl.joint_SMCStructure+3, 0, ERRor_Roll[0], arm_ctrl.joints[3].velocity);
					SMC_SmcCalculate(arm_ctrl.joint_SMCStructure+3);

					// 关节5
					SMC_ErrorUpdate_Pos(arm_ctrl.joint_SMCStructure+4, arm_ctrl.joints[4].target_pos, arm_ctrl.joints[4].position, arm_ctrl.joints[4].velocity);
					SMC_SmcCalculate(arm_ctrl.joint_SMCStructure+4);

					// GM2006 滚转PID
					ERRor_Roll[1] = get_relative_pos(arm_ctrl.joints[5].position, arm_ctrl.joints[5].target_pos,PI, -PI);
					PID_Calculate(arm_ctrl.Roll_GM2006, 0, ERRor_Roll[1]);
					PID_Calculate(arm_ctrl.Roll_GM2006+1, Joint6_Roll_MG2006.speed_rpm * GM2006_RPM_TO_Speed, arm_ctrl.Roll_GM2006->Output);

					//云台处理0
					ERRor_Gimbal_Yaw = get_relative_pos(fmodf(arm_ctrl.Gimbal_YawTarget + arm_ctrl.Gimbal_YawOffest + Gimbal_zero_angle, 8191),
					Gimbal_Yaw_MG6020.ecd, 8191, 0);
					SMC_ErrorUpdate_Pos(arm_ctrl.Gimbal_SMCStructure, 0, ERRor_Gimbal_Yaw, Gimbal_Yaw_MG6020.speed_rpm);
					SMC_SmcCalculate(arm_ctrl.Gimbal_SMCStructure);
					
					//爪子处理
					if(arm_ctrl.zhuazishut == 1){
						arm_ctrl.zhuazi_angle = -20;
						
					}else if(arm_ctrl.zhuazishut == 0){
						arm_ctrl.zhuazi_angle = 0;
					}
			}else {
					for (int i = 1; i < 6; i++) {
							arm_ctrl.joints[i].target_pos = arm_ctrl.joints[i].position;
							arm_ctrl.joints[i].set_pos    = arm_ctrl.joints[i].position;
					}
					arm_ctrl.Yaw_offest = INS.Yaw.Angle * Angle_To_pi;
					arm_ctrl.joints[1].set_pos = 0;
			}
        osDelay(1);
   }
}

static void Arm_status_Ctrl(void) {
    if(Joint2_Pitch1_DM8009.err == 1 && Joint3_Pitch2_DM8009.err == 1 &&
       Joint4_Roll1_DM4310.err == 1 && Joint5_PitchOrYaw_DM4310.err == 1) {
        arm_staus.Arm_Ready = true;
    } else {
        arm_staus.Arm_Ready = false;
    }
    if(Joint2_Pitch1_DM8009.torque < 0.2f && Joint3_Pitch2_DM8009.torque < 0.2f &&
       Joint4_Roll1_DM4310.torque < 0.2f && Joint5_PitchOrYaw_DM4310.torque < 0.2f) {
        arm_staus.Dead_flag = true;
    } else {
        arm_staus.Dead_flag = false;
    }
    if(Joint2_Pitch1_DM8009.velocity > 1.5f && Joint3_Pitch2_DM8009.velocity > 1.5f &&
       Joint4_Roll1_DM4310.velocity > 1.5f && Joint5_PitchOrYaw_DM4310.position > 1.5f) {
        arm_staus.Arm_OverSpeed = true;
    } else {
        arm_staus.Arm_OverSpeed = false;
    }
}

void SET_Angle(float* angleSet, float joint1, float joint2, float joint3, float joint4, float joint5, float joint6) {
    // 快速填充数组
    float temp[6] = {joint1, joint2, joint3, joint4, joint5, joint6};
    for(int i=0; i<6; i++) {
        arm_ctrl.joints[i].set_pos = temp[i];
    }
}

void SET_Angle_OneKey(float* temp)
{
    for(int i=0; i<6; i++) {
        arm_ctrl.joints[i].set_pos = temp[i];
    }
}

uint8_t Angle_Point_Change(float* temp)
{
	// 快速填充数组
	for(int i=0; i<5; i++) {
        if(fabs(get_relative_pos(temp[i], arm_ctrl.joints[i].position,PI, -PI))>=0.1f)
		{
			return 0;
		}
    }
	return 1;
}

void PC_Reset(void)
{
	Key_Counter.counter[6] = 0;
	Key_Counter.counter[8] = 0;
	Key_Counter.counter[10] = 0;
	Key_Counter.counter[11] = 0;
	Key_Counter.counter[12] = 0;
	Key_Counter.counter[13] = 0;
	Key_Counter.counter[14] = 0;
	Key_Counter.counter[15] = 0;
}

static void RC_ARMctrl(void) {
    if (Infantry_Mode != No_Force_mode) {
		if (Infantry_Mode == Separation_mode) {
			arm_ctrl.Yaw_offest -= rc_ctrl.rc.ch[2] / 330000.0f;
			Chassis_mode =  Chassis_Normal_Mood;
			PC_Reset();
		}else if (Infantry_Mode == Arm_mode) {
			Arm_Kinematic.T_X += rc_ctrl.rc.ch[0] / 33000.0f;
			Arm_Kinematic.T_Y += rc_ctrl.rc.ch[1] / 33000.0f;
			Arm_Kinematic.T_Z += rc_ctrl.rc.ch[3] / 33000.0f;
			arm_ctrl.zhuazi_angle += rc_ctrl.rc.ch[2] / 11000.0f;
			SET_Angle(NULL, Arm_Kinematic.Angle1, -Arm_Kinematic.Angle2, -Arm_Kinematic.Angle3, Arm_Kinematic.Angle4, -Arm_Kinematic.Angle5, Arm_Kinematic.Angle6);
			Key_Counter.counter[9] = 1;
			PC_Reset();
		}else if(Infantry_Mode == Follow_mode){
			arm_ctrl.Yaw_offest = INS.Yaw.Angle * Angle_To_pi;
			if(rc_ctrl.rc.ch[4]>600){
				Chassis_mode = Dipa_mode;
			}else if(rc_ctrl.rc.ch[4]<-600){
				Chassis_mode = Padi_mode;
			}else if(rc_ctrl.rc.ch[3]<-600){
				Chassis_mode = C_Mood;
			}else if(rc_ctrl.rc.ch[3]>600){
				Chassis_mode = Track_Mood;
			}else{
				Chassis_mode = Chassis_Normal_Mood;
			}
			Key_Counter.counter[9] = 1;
			PC_Reset();
		}else if(Infantry_Mode == Check_mode){
			
		}else if (Infantry_Mode == PC_Control) {
				arm_ctrl.Gimbal_Pitch_T -= rc_ctrl.mouse.y / 3300.0f;
			//左键控制云台yaw轴
			if(IF_MOUSE_PRESSED_LEFT){
				arm_ctrl.Gimbal_YawOffest -= rc_ctrl.mouse.x / 66.0f;
			}
			if(Key_Counter.counter[6] == 1){//爪子开合
				arm_ctrl.zhuazishut = !arm_ctrl.zhuazishut;
				Key_Counter.counter[6] = 0;
			}
			if(Key_Counter.counter[9]){
				arm_ctrl.Yaw_offest = INS.Yaw.Angle * Angle_To_pi;
			}else{
				arm_ctrl.Yaw_offest -= rc_ctrl.mouse.x/60000.0f;
			}
			if(IF_KEY_PRESSED_CTRL&&IF_KEY_PRESSED_E)
				arm_ctrl.Roll_Offest += 25;
			else if(IF_KEY_PRESSED_E)
				arm_ctrl.Roll_Offest -= 25;
			//R键机械臂进入预映射状态,再次点击进入映射
            if (Key_Counter.counter[8] == 1) {
								arm_ctrl.Gimbal_YawOffest = 0;
                arm_ctrl.joints[0].offset = mapping_joints.Ref_Angle[0];
                arm_ctrl.joints[1].offset = mapping_joints.Ref_Angle[1] + 0.25f;
                arm_ctrl.joints[2].offset = mapping_joints.Ref_Angle[2] + 0.40f;
                arm_ctrl.joints[3].offset = mapping_joints.Ref_Angle[3];
                arm_ctrl.joints[4].offset = mapping_joints.Ref_Angle[4];
                arm_ctrl.joints[5].offset = mapping_joints.Ref_Angle[5];
								arm_ctrl.Gimbal_YawTarget = 4095;
								if(Key_Counter.counter[12] == 0)
								SET_Angle(NULL, 0, 0.25f, -0.40f, 0, 0, 0);
                arm_ctrl.Arm_perferFlag = 1;				
            } 
			else if (Key_Counter.counter[8] == 2) {
                arm_ctrl.joints[0].set_pos = mapping_joints.Ref_Angle[0] - arm_ctrl.joints[0].offset;
                arm_ctrl.joints[1].set_pos = -mapping_joints.Ref_Angle[1] + arm_ctrl.joints[1].offset;
                arm_ctrl.joints[2].set_pos = mapping_joints.Ref_Angle[2] - arm_ctrl.joints[2].offset;
                arm_ctrl.joints[3].set_pos = Arm_Kinematic.Angle4;
                arm_ctrl.joints[4].set_pos = -Arm_Kinematic.Angle5;
                arm_ctrl.joints[5].set_pos = Arm_Kinematic.Angle6 - arm_ctrl.joints[5].offset;
								arm_ctrl.Arm_perferFlag = 1;
            } 
			else {
								Key_Counter.counter[12] = 0;
								arm_ctrl.Gimbal_YawTarget = 0;
                SET_Angle(NULL, 0, 0.16f, 0, 0, 0, 0);
								arm_ctrl.Arm_perferFlag = 0;
            }
			if(arm_ctrl.Arm_perferFlag == 1){
				
				if(IF_KEY_PRESSED_CTRL&&IF_KEY_PRESSED_Z){
					if(Angle_Point_Change(SET_OneKey_MySet_left)|| One_key_Flag == 2){
						One_key_Flag =2;
						arm_ctrl.zhuazishut = 0;
						SET_Angle_OneKey(SET_OneKey_MyUp_left);
					}else if(Angle_Point_Change(SET_OneKey_Myready_left)|| One_key_Flag == 1){
						One_key_Flag =1;
						arm_ctrl.zhuazishut = 1;
						SET_Angle_OneKey(SET_OneKey_MySet_left);
					}else{
						One_key_Flag =0;
//						arm_ctrl.zhuazishut =0;
						SET_Angle_OneKey(SET_OneKey_Myready_left);
					}
				}
				else if(IF_KEY_PRESSED_CTRL&&IF_KEY_PRESSED_C){
					if(Angle_Point_Change(SET_OneKey_MySet_Right)|| One_key_Flag == 2){
						One_key_Flag =2;
						arm_ctrl.zhuazishut =0;
						SET_Angle_OneKey(SET_OneKey_MyUp_Right);
					}else if(Angle_Point_Change(SET_OneKey_Myready_Right)|| One_key_Flag == 1){
						One_key_Flag =1;
						arm_ctrl.zhuazishut =1;
						SET_Angle_OneKey(SET_OneKey_MySet_Right);
					}else{
						One_key_Flag =0;
						arm_ctrl.zhuazishut =1;
						SET_Angle_OneKey(SET_OneKey_Myready_Right);
					}
				}
				else if(IF_KEY_PRESSED_Z){
					if(Angle_Point_Change(SET_OneKey_MySet_left)|| One_key_Flag == 2){
							One_key_Flag =2;
							arm_ctrl.zhuazishut = 1;
						SET_Angle_OneKey(SET_OneKey_Myready_left);
					}else if(Angle_Point_Change(SET_OneKey_MyUp_left)|| One_key_Flag == 1){
							One_key_Flag =1;
							arm_ctrl.zhuazishut = 0;
						SET_Angle_OneKey(SET_OneKey_MySet_left);
							One_key_Time = DWT_GetTimeline_ms();
					}else{
							One_key_Flag =0;
//						arm_ctrl.zhuazishut =1;
						SET_Angle_OneKey(SET_OneKey_MyUp_left);
							One_key_Time = DWT_GetTimeline_ms();
					}
				}
				else if(IF_KEY_PRESSED_C){
					if(Angle_Point_Change(SET_OneKey_MySet_Right)|| One_key_Flag == 2){
						One_key_Flag =2;
						arm_ctrl.zhuazishut =1;
						SET_Angle_OneKey(SET_OneKey_Myready_Right);
					}else if(Angle_Point_Change(SET_OneKey_MyUp_Right)|| One_key_Flag == 1){
						One_key_Flag =1;
						arm_ctrl.zhuazishut =0;
						SET_Angle_OneKey(SET_OneKey_MySet_Right);
						One_key_Time = DWT_GetTimeline_ms();
					}else{
						One_key_Flag =0;
						arm_ctrl.zhuazishut =0;
						SET_Angle_OneKey(SET_OneKey_MyUp_Right);
						One_key_Time = DWT_GetTimeline_ms();
					}
				}
				else if(Key_Counter.counter[12] == 1){
					switch(Mouse_Count)
					{
						case 0:
							SET_Angle_OneKey(Mouse_key_MySet[Mouse_Count]);
							break;
						case 1:
							SET_Angle_OneKey(Mouse_key_MySet[Mouse_Count]);
							break;
						case 2:
							SET_Angle_OneKey(Mouse_key_MySet[Mouse_Count]);
							break;
						case 3:
							SET_Angle_OneKey(Mouse_key_MySet[Mouse_Count]);
							break;
						case 4:
							SET_Angle_OneKey(Mouse_key_MySet[Mouse_Count]);
							break;
						case 5:
							SET_Angle_OneKey(Mouse_key_MySet[Mouse_Count]);
							break;
						default:
							break;

					}
				}else if(Key_Counter.counter[12] == 2){
					arm_ctrl.zhuazishut = 0;
					switch(Mouse_Count)
					{
						case 0:
							SET_Angle_OneKey(Mouse_key_MyUp[Mouse_Count]);
							break;
						case 1:
							SET_Angle_OneKey(Mouse_key_MyUp[Mouse_Count]);
							break;
						case 2:
							SET_Angle_OneKey(Mouse_key_MyUp[Mouse_Count]);
							break;
						case 3:
							SET_Angle_OneKey(Mouse_key_MyUp[Mouse_Count]);
							break;
						case 4:
							SET_Angle_OneKey(Mouse_key_MyUp[Mouse_Count]);
							break;
						case 5:
							SET_Angle_OneKey(Mouse_key_MyUp[Mouse_Count]);
							break;
						default:
							break;

					}
				}
				else{
					One_key_Flag = 0;
					Key_Counter.counter[12] = 0;
					One_key_Time = DWT_GetTimeline_ms();
				}
				
			}else{
				One_key_Time = DWT_GetTimeline_ms();
			}
			
			//爪子抓取标志
//            if(mapping_joints.Key & 0x04) arm_ctrl.zhuazi_angle -= 0.1f;
//            else if(mapping_joints.Key & 0x08) arm_ctrl.zhuazi_angle += 0.05f;
			
			// 模式切换纯逻辑 (基于按键状态翻转)
			if (Key_Counter.counter[9]&&Chassis_mode == Chassis_Normal_Mood)
			{
				// 当前处于普通模式：检测哪个标志位变成 1，就进入哪个模式，并清空其他标志位
				if (IF_MOUSE_PRESSED_RIGH) 
				{
					Chassis_mode = Dipa_mode;
					Key_Counter.counter[15] = 0;
					Key_Counter.counter[10] = 0;
				}
				else if (Key_Counter.counter[15]&&IF_KEY_PRESSED_SHIFT&&(!Key_Counter.counter[8])) 
				{
					Chassis_mode = C_Mood;
//					Key_Counter.counter[14] = 0;
					Key_Counter.counter[10] = 0;
				}
				else if (Key_Counter.counter[10]) 
				{
					Chassis_mode = Track_Mood;
//					Key_Counter.counter[14] = 0;
					Key_Counter.counter[15] = 0;
				}else{
					Key_Counter.counter[10] = 0;
					Key_Counter.counter[15] = 0;
				}
			}
			else if(!Key_Counter.counter[9])
			{
				Chassis_mode = Chassis_Normal_Mood;
				Key_Counter.counter[10] = 0;
				Key_Counter.counter[15] = 0;
			}else{
				// 当前处于特殊模式：只有当前模式的标志位变回 0，才能退回 Normal
				// 退回前，持续清零其他所有按键的 counter，实现跨模式完全屏蔽
				if (Chassis_mode == C_Mood)
				{
					arm_ctrl.Yaw_offest = INS.Yaw.Angle * Angle_To_pi;
					if (Key_Counter.counter[15] == 0 || (!IF_KEY_PRESSED_SHIFT)) {Chassis_mode = Chassis_Normal_Mood;Key_Counter.counter[15] = 0;}
//					Key_Counter.counter[14] = 0; 
					Key_Counter.counter[10] = 0;
				}
				else if (Chassis_mode == Dipa_mode)
				{
					arm_ctrl.Yaw_offest = INS.Yaw.Angle * Angle_To_pi;
					if (!IF_MOUSE_PRESSED_RIGH) Chassis_mode = Chassis_Normal_Mood;
					Key_Counter.counter[15] = 0; Key_Counter.counter[10] = 0; 
				}
				else if (Chassis_mode == Track_Mood)
				{
					arm_ctrl.Yaw_offest = INS.Yaw.Angle * Angle_To_pi;
					if (Key_Counter.counter[10] == 0) Chassis_mode = Chassis_Normal_Mood;
//					Key_Counter.counter[15] = 0;
					Key_Counter.counter[15] = 0;
				}
			}
    }
        
		// 限幅处理
		if(arm_ctrl.joints[0].set_pos < Min_limit_Arm[0]) arm_ctrl.joints[0].set_pos = Min_limit_Arm[0];
		else if(arm_ctrl.joints[0].set_pos > Max_limit_Arm[0]) arm_ctrl.joints[0].set_pos = Max_limit_Arm[0];
		
		if(arm_ctrl.joints[2].set_pos < Min_limit_Arm[2]) arm_ctrl.joints[2].set_pos = Min_limit_Arm[2];
		else if(arm_ctrl.joints[2].set_pos > Max_limit_Arm[2]) arm_ctrl.joints[2].set_pos = Max_limit_Arm[2];
		
		if(arm_ctrl.joints[4].set_pos < Min_limit_Arm[4]) arm_ctrl.joints[4].set_pos = Min_limit_Arm[4];
		else if(arm_ctrl.joints[4].set_pos > Max_limit_Arm[4]) arm_ctrl.joints[4].set_pos = Max_limit_Arm[4];
		
		if(arm_ctrl.zhuazi_angle > 10) arm_ctrl.zhuazi_angle = 10;
		else if(arm_ctrl.zhuazi_angle < -20) arm_ctrl.zhuazi_angle = -20;
        
		if(arm_ctrl.Yaw_offest > PI) arm_ctrl.Yaw_offest = -PI;
		else if(arm_ctrl.Yaw_offest < -PI) arm_ctrl.Yaw_offest = PI;
		
		if(arm_ctrl.Gimbal_Pitch_T > 50)
			arm_ctrl.Gimbal_Pitch_T  = 50;
		else if(arm_ctrl.Gimbal_Pitch_T < -35)
			arm_ctrl.Gimbal_Pitch_T = -35;
		
		if(arm_ctrl.Gimbal_YawOffest >8191)
			arm_ctrl.Gimbal_YawOffest = 8191;
		else if(arm_ctrl.Gimbal_YawOffest <-8191)
			arm_ctrl.Gimbal_YawOffest =-8191;
			
        // 动态限幅处理
		float limit =  get_pitch_limit_by_yaw(arm_ctrl.joints[0].position);
		if(limit > arm_ctrl.joints[1].position&&arm_ctrl.joints[1].set_pos<limit){
			if(arm_ctrl.joints[1].set_pos<limit-0.1f)
				arm_ctrl.joints[1].set_pos = limit;
			arm_ctrl.joints[1].target_pos = constrain_pitch_dynamic((float)arm_ctrl.joints[1].set_pos, arm_ctrl.joints[0].position, 0);
		}
		float limit2 = get_pitch2_limit_by_pitch1(arm_ctrl.joints[1].position, 1);
		if(arm_ctrl.joints[2].set_pos < limit2)
		{
			arm_ctrl.joints[2].set_pos = limit2;
		}
		else if(arm_ctrl.joints[2].set_pos>(limit2 = get_pitch2_limit_by_pitch1(arm_ctrl.joints[1].position, 0)))
		{
			arm_ctrl.joints[2].set_pos = limit2;
		}


    } else {
        SET_Angle(NULL, 0, 0, 0, 0, 0, 0);
        Arm_Kinematic.T_Yaw_D = 0;
        Arm_Kinematic.T_Roll_D = 0;
        Arm_Kinematic.T_X = 0;
        Arm_Kinematic.T_Y = 0;
        Arm_Kinematic.T_Z = 0;
        arm_ctrl.zhuazi_angle = 0;
    }
}
