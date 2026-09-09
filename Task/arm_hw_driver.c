#include "arm_hw_driver.h"
#include "Arm.h"
#include "tim.h"
#include "Bsp_DBUS/uart_bsp.h"

// 将硬件信息和数据结构进行映射
typedef struct {
    FDCAN_HandleTypeDef* hcan;
    uint32_t tx_id;
    dam_struct* motor_data;
} ArmMotor_HW_t;

// 确保此处 extern 了相关的电机变量，或者您在此处包含对应的外设头文件
extern dam_struct Joint1_Yaw1_DM8009;
extern dam_struct Joint2_Pitch1_DM8009;
extern dam_struct Joint3_Pitch2_DM8009;
extern dam_struct Joint4_Roll1_DM4310;
extern dam_struct Joint5_PitchOrYaw_DM4310;

ArmMotor_HW_t arm_motors[5] = {
    {&hfdcan2, Joint1_DM8009_TX_ID, &Joint1_Yaw1_DM8009},
    {&hfdcan2, Joint2_DM8009_TX_ID, &Joint2_Pitch1_DM8009},
    {&hfdcan2, Joint3_DM8009_TX_ID, &Joint3_Pitch2_DM8009},
    {&hfdcan1, Joint4_DM4310_TX_ID, &Joint4_Roll1_DM4310},
    {&hfdcan1, Joint5_DM4310_TX_ID, &Joint5_PitchOrYaw_DM4310}
};

void Gimbal_Pitch_Set(float angle)
{
	__HAL_TIM_SET_COMPARE(&htim1, TIM_CHANNEL_3, (uint16_t)(angle* 1.11f+150));
}

void Damiao_Enable(void) {
    for (int i = 0; i < 5; i++) {
        if (arm_motors[i].motor_data->err > 1) {
            Motor_clear(arm_motors[i].hcan, arm_motors[i].tx_id);
        } else if (arm_motors[i].motor_data->err != 1) {
            Motor_enable(arm_motors[i].hcan, arm_motors[i].tx_id);
        }
    }
}

void Damiao_DisEnable(void) {
    for (int i = 0; i < 5; i++) {
        if (arm_motors[i].motor_data->err > 1) {
            Motor_clear(arm_motors[i].hcan, arm_motors[i].tx_id);
        } else if (arm_motors[i].motor_data->err != 0) {
            Motor_disable(arm_motors[i].hcan, arm_motors[i].tx_id);
        }
    }
}

void Damiao_Send(void *argument) {
    osDelay(50);
    CanFD1_FilterConfig();
    CanFD2_FilterConfig();
    CanFD3_FilterConfig();
    for(;;) {
        if (Infantry_Mode != No_Force_mode&&Infantry_Mode != Check_mode) {
            Damiao_Enable();
            Gimbal_Pitch_Set(arm_ctrl.Gimbal_Pitch_T);
			
//			Motor_Save_zero(&hfdcan2, Joint2_DM8009_TX_ID);
//			DWT_Delay_us(90);
//			Motor_Save_zero(&hfdcan2, Joint3_DM8009_TX_ID);
//			DWT_Delay_us(90);
//			Motor_Save_zero(&hfdcan1, Joint4_DM4310_TX_ID);
//			DWT_Delay_us(90);
//			Motor_Save_zero(&hfdcan1, Joint5_DM4310_TX_ID);
//			DWT_Delay_us(90);
			
						MIT_CtrlMotor(&hfdcan2, Joint2_DM8009_TX_ID, 0, 0, 0, 0, arm_ctrl.joint_SMCStructure[1].u);
						DWT_Delay_us(90);
            
            PosSpeed_CtrlMotor(&hfdcan2, Joint3_DM8009_TX_ID, arm_ctrl.joints[2].target_pos, 10.0f);
            DWT_Delay_us(90);
            
            MIT_CtrlMotor(&hfdcan1, Joint4_DM4310_TX_ID, 0, 0, 0, 0, arm_ctrl.joint_SMCStructure[3].u);
            DWT_Delay_us(90);
            
            MIT_CtrlMotor(&hfdcan1, Joint5_DM4310_TX_ID, 0, 0, 0, 0, arm_ctrl.joint_SMCStructure[4].u);
            DWT_Delay_us(90); 
            
            fdcanx_send_Motor(&hfdcan1, 0x200, (arm_ctrl.Roll_GM2006+1)->Output, 0, 
                              (135.0f - arm_ctrl.zhuazi_angle) * 1.11f + arm_ctrl.zhuazi_Angle_offest[0],
                              (135.0f + arm_ctrl.zhuazi_angle) * 1.11f + arm_ctrl.zhuazi_Angle_offest[1]);
						DWT_Delay_us(90);
						fdcanx_send_Motor(&hfdcan3, 0x1FF, arm_ctrl.Gimbal_SMCStructure->u, 0, 0, 0);
            DWT_Delay_us(90);
        } else {
            Damiao_DisEnable();
            
            MIT_CtrlMotor(&hfdcan2, Joint1_DM8009_TX_ID, 0, 0, 0, 0, 0);
            DWT_Delay_us(90);
            MIT_CtrlMotor(&hfdcan2, Joint2_DM8009_TX_ID, 0, 0, 0, 0, 0);
            DWT_Delay_us(90);
            PosSpeed_CtrlMotor(&hfdcan2, Joint3_DM8009_TX_ID, arm_ctrl.joints[2].target_pos, 0);
            DWT_Delay_us(90);
            MIT_CtrlMotor(&hfdcan1, Joint4_DM4310_TX_ID, 0, 0, 0, 0, 0);
            DWT_Delay_us(90);
            MIT_CtrlMotor(&hfdcan1, Joint5_DM4310_TX_ID, 0, 0, 0, 0, 0);
            DWT_Delay_us(90);
            
            fdcanx_send_Motor(&hfdcan1, 0x200, 0, 0, 
                              (135.0f - arm_ctrl.zhuazi_angle) * 1.11f + arm_ctrl.zhuazi_Angle_offest[0], 
                              (135.0f + arm_ctrl.zhuazi_angle) * 1.11f + arm_ctrl.zhuazi_Angle_offest[1]);
						DWT_Delay_us(90);
						fdcanx_send_Motor(&hfdcan3, 0x1FF, 0, 0, 0, 0);
            DWT_Delay_us(90);
        }
        osDelay(1);
    }
}
