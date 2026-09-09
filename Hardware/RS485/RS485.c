#include "RS485/RS485.h"
#include "Bsp_DBUS/uart_bsp.h"
#include "Protocol/protocol.h"
#include "usart.h"
#include "IMU_Task.h"
#include "Arm.h" 

ChassisDef Chassis_mode;
ChassisDef Last_ChassisMode;
uint8_t RS_485_1_buffer = 0;
uint8_t RS_485_2_buffer = 0;

__attribute__((section(".ram_d1"))) uint8_t RX485_1_Data[2][80];
__attribute__((section(".ram_d1"))) uint8_t RX485_2_Data[2][80];
__attribute__((section(".ram_d1"))) uint8_t TXData_buffer[RS485_1_DataLen*2];

float_to_32IEEE Arm_Yaw;

void RS485_1_Init()
{
	HAL_UART_Receive_DMA(&huart2, RX485_1_Data[0], RS485_1_DataLen*2); 
	__HAL_LINKDMA(&huart2, hdmarx, hdma_usart2_rx);
	__HAL_UART_ENABLE_IT(&huart2, UART_IT_IDLE);
}

void RS485_2_Init()
{
	HAL_UART_Receive_DMA(&huart3, RX485_2_Data[0], RS485_2_DataLen*2); 
	__HAL_LINKDMA(&huart3, hdmarx, hdma_usart3_rx);
	__HAL_UART_ENABLE_IT(&huart3, UART_IT_IDLE);
}

void RS485_1_Send()
{
	static float_to_32IEEE Yaw_;
	static float_to_32IEEE Yaw_Speed;
	static float_to_32IEEE Yaw_offest;
	
	Yaw_.float_num = INS.Yaw.Angle * Angle_To_pi;
    
	Arm_Yaw.float_num = arm_ctrl.joints[0].target_pos; 
	Yaw_Speed.float_num = INS.Gyro[2];
	Yaw_offest.float_num = arm_ctrl.Yaw_offest;
	
	memcpy(&TXData_buffer, &rc_ctrl, 22);
	TXData_buffer[22] = Arm_Yaw.D_Data[0];
	TXData_buffer[23] = Arm_Yaw.D_Data[1];
	TXData_buffer[24] = Arm_Yaw.D_Data[2];
	TXData_buffer[25] = Arm_Yaw.D_Data[3];
	
	TXData_buffer[26] = Yaw_.D_Data[0];
	TXData_buffer[27] = Yaw_.D_Data[1];
	TXData_buffer[28] = Yaw_.D_Data[2];
	TXData_buffer[29] = Yaw_.D_Data[3];
	
	TXData_buffer[30] = INS.Pitch.Angle_D[0];
	TXData_buffer[31] = INS.Pitch.Angle_D[1];
	TXData_buffer[32] = INS.Pitch.Angle_D[2];
	TXData_buffer[33] = INS.Pitch.Angle_D[3];
	
	TXData_buffer[34] = INS.Roll.Angle_D[0];
	TXData_buffer[35] = INS.Roll.Angle_D[1];
	TXData_buffer[36] = INS.Roll.Angle_D[2];
	TXData_buffer[37] = INS.Roll.Angle_D[3];
	
	TXData_buffer[38] = Yaw_Speed.D_Data[0];
	TXData_buffer[39] = Yaw_Speed.D_Data[1];
	TXData_buffer[40] = Yaw_Speed.D_Data[2];
	TXData_buffer[41] = Yaw_Speed.D_Data[3];
	
	TXData_buffer[42] = Yaw_offest.D_Data[0];
	TXData_buffer[43] = Yaw_offest.D_Data[1];
	TXData_buffer[44] = Yaw_offest.D_Data[2];
	TXData_buffer[45] = Yaw_offest.D_Data[3];
	TXData_buffer[46] = Chassis_mode + Key_Counter.counter[9]*0x10;
	TXData_buffer[47] = 0x01&arm_ctrl.Arm_perferFlag;
	append_crc16_check_sum(TXData_buffer, RS485_1_DataLen);
	HAL_UART_Transmit_DMA(&huart2, TXData_buffer, RS485_1_DataLen);
}

void RS485_1_DataSlove(void)
{
	static float_to_32IEEE positions_AngleYaw;
	memcpy(&positions_AngleYaw, RX485_1_Data[RS_485_1_buffer], 4);
    //
	arm_ctrl.joints[0].position = positions_AngleYaw.float_num;
}

void RS485_1_IdleCallback(void)
{
	RS485_1_DataSlove();
  	RS_485_1_buffer = !RS_485_1_buffer; 
	HAL_UART_Receive_DMA(&huart2, RX485_1_Data[RS_485_1_buffer], RS485_1_DataLen);
}


void RS485_2_SendFOCmoter(uint16_t head, int16_t TargetAngle, uint8_t flag_mode)
{
	static __attribute__((section(".ram_d1"))) uint8_t TXdata[5];
	TXdata[0] = head&0xff;
	TXdata[1] = (head>>8)&0xff;
	TXdata[2] = TargetAngle&0xff;
	TXdata[3] = (TargetAngle>>8)&0xff;
	TXdata[4] = flag_mode;
	HAL_UART_Transmit_DMA(&huart3, TXdata,RS485_2_DataLen);
}

void RS485_2_IdleCallback(void)
{
    RS_485_2_buffer = !RS_485_2_buffer; 
	HAL_UART_Receive_DMA(&huart3, RX485_2_Data[RS_485_2_buffer], RS485_2_DataLen);
}

void HAL_UART_TxCpltCallback(UART_HandleTypeDef *huart)
{
    if (huart->Instance == USART2)
    {
       // Reserved 
    }
}
