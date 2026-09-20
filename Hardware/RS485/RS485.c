#include "string.h"
#include "usart.h"
#include "chassis.h"
#include "Damiao/damiao.h"
#include "CRC/protocol.h"
#include "Bsp_DBUS/uart_bsp.h"
#include "RS485/RS485.h"
uint8_t RX_RS485_1_Data[2][RS485_1_DATALEN*2] __attribute__((section(".dma_buffer"), aligned(32)));
uint8_t RX_RS485_2_Data[2][RS485_2_DATALEN*2] __attribute__((section(".dma_buffer"), aligned(32)));
uint8_t TX_RS485_1_Data[RS485TX_1_DATALEN] __attribute__((section(".dma_buffer"), aligned(32)));
uint8_t RS485_RX_1_Buffer_IDX = 0;
uint8_t RS485_RX_2_Buffer_IDX = 0;
RS485_RX_DataStructure RX_Data_Ctrl;
extern osThreadId_t UI_TaskHandle; // CubeMX Զ

void RS485_1_Init()
{
	__HAL_LINKDMA(&huart1, hdmarx, hdma_usart1_rx);
	HAL_UART_Receive_DMA(&huart1, RX_RS485_1_Data[0],RS485_1_DATALEN);
	__HAL_UART_ENABLE_IT(&huart1, UART_IT_IDLE);
	HAL_GPIO_WritePin(RS485_1_TXEN_PORT, RS485_1_TXEN_PIN, GPIO_PIN_RESET);
}
void RS485_2_Init()
{
	__HAL_LINKDMA(&huart6, hdmarx, hdma_usart6_rx);
	HAL_UART_Receive_DMA(&huart6, RX_RS485_2_Data[0],RS485_2_DATALEN);
	__HAL_UART_ENABLE_IT(&huart6, UART_IT_IDLE);
	HAL_GPIO_WritePin(RS485_2_TXEN_PORT, RS485_2_TXEN_PIN, GPIO_PIN_RESET);
}

void RS485_1_TX(uint8_t* Data, uint8_t len)
{
	SCB_CleanDCache_by_Addr((uint32_t*)Data, len);
	HAL_GPIO_WritePin(RS485_1_TXEN_PORT, RS485_1_TXEN_PIN, GPIO_PIN_SET);
	HAL_UART_Transmit_DMA(&huart1,Data, len);
}
void RS485_2_TX(uint8_t* Data, uint8_t len)
{
	HAL_GPIO_WritePin(RS485_2_TXEN_PORT, RS485_2_TXEN_PIN, GPIO_PIN_SET);
	HAL_UART_Transmit_DMA(&huart6,Data, len);
}

static void RS485_1TXData_slove(void)
{
	static float_to_32IEEE Data_inf;
	Data_inf.float_num = DM_ARM_Yawjoint.position;
	memcpy(TX_RS485_1_Data, &Data_inf, 4);
	RS485_1_TX(TX_RS485_1_Data, RS485TX_1_DATALEN);
}
void RS485_1_CallBack()
{
	RS485_1TXData_slove();
	SCB_InvalidateDCache_by_Addr((uint32_t*)RX_RS485_1_Data[RS485_RX_1_Buffer_IDX], RS485_1_DATALEN);
	RS485_Data_slove(RX_RS485_1_Data[RS485_RX_1_Buffer_IDX]);
	RS485_RX_1_Buffer_IDX =  !RS485_RX_1_Buffer_IDX;
	HAL_UART_Receive_DMA(&huart1, RX_RS485_1_Data[RS485_RX_1_Buffer_IDX],RS485_1_DATALEN);
}
void RS485_Data_slove(uint8_t* data)
{
	static uint16_t CRC16;
	CRC16 = get_crc16_check_sum(data, RS485_1_DATALEN-2, 0xffff);
	RX_Data_Ctrl.CRC16 = data[RS485_1_DATALEN-2]|(data[RS485_1_DATALEN-1]<<8);
	if(CRC16 == RX_Data_Ctrl.CRC16)
	{
		memcpy(&rc_ctrl,RX_RS485_1_Data[RS485_RX_1_Buffer_IDX],22);
		memcpy(&RX_Data_Ctrl, &data[22], 24);
		Chassis_mode = data[46]&0x0F;
		Chassis_Structure.Is_Fellow = data[46]&0x10;
		RX_Data_Ctrl.Other_Flag = data[47];
		RX_Data_Ctrl.CNT = 0;
		RC_MODE_CONTROL();
	}
	else
	{
		RX_Data_Ctrl.CNT++;
		if(RX_Data_Ctrl.CNT>=30){
			RX_Data_Ctrl.CNT = 0;
			__disable_irq();        // жϣЧ__set_FAULTMASK(1)
			HAL_NVIC_SystemReset(); // ϵͳλ
		}
	}
}

void RS485_2_CallBack()
{
	RS485_RX_2_Buffer_IDX =  !RS485_RX_2_Buffer_IDX;
	HAL_UART_Receive_DMA(&huart6, RX_RS485_2_Data[RS485_RX_2_Buffer_IDX],RS485_2_DATALEN);
}

void HAL_UART_TxCpltCallback(UART_HandleTypeDef *huart)
{
    if (huart->Instance == USART1)
    {
        // лؽģʽ
        HAL_GPIO_WritePin(RS485_1_TXEN_PORT, RS485_1_TXEN_PIN, GPIO_PIN_RESET);
    }else if (huart->Instance == USART3) {
        //  uiSendTask һ־
        osThreadFlagsSet(UI_TaskHandle, 0x01);
    }else if(huart->Instance == USART6)
	{
		HAL_GPIO_WritePin(RS485_2_TXEN_PORT, RS485_2_TXEN_PIN, GPIO_PIN_RESET);
	}
}

