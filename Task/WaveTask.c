#include "WaveTask.h"
#include "usart.h"
#include "Mycan/Mycan.h"
#include "Damiao/damiao.h"
#include "CRC/protocol.h"
#include "RS485/RS485.h"
#include "Mycan/Mycan.h"
#include "cmsis_os2.h" 
#include <stdio.h>
VofaDef WaveData;
extern float test_T,A,f;
uint32_t t;
void Wave_Task(void *argument)
{
	while(1){
		if(t>=1&&t<12000){
			t++;
		switch(t/1000)
		{
			case 0:
			case 1:f=1;break;
			case 2:break;
			case 3:f=2;break;
			case 4:break;
			case 5:f=3;break;
			case 6:break;
			case 7:f=4;break;
			case 8:break;
			case 9:f=5;break;
			case 10:break;
			case 11:f=6;break;
			case 12:f=0;break;
			
		}
	}
//		HAL_UART_DMAStop(&huart1);
		WaveData.ProcessedData.head = 0xBBAA;
		WaveData.ProcessedData.packlen = sizeof(WaveData.ProcessedData.data);
		WaveData.ProcessedData.data[0] = DWT_GetTimeline_s();
		WaveData.ProcessedData.data[1] = DM_ARM_Yawjoint.torque;
		WaveData.ProcessedData.data[2] = DM_ARM_Yawjoint.velocity;
		WaveData.ProcessedData.data[3] = DM_ARM_Yawjoint.position;
		append_crc16_check_sum(WaveData.Data, sizeof(WaveData));
		HAL_UART_Transmit_DMA(&huart10, WaveData.Data, sizeof(WaveData));
//		printf("%f,%f,%f,%f\n",DWT_GetTimeline_s(), f, test_T, DM_ARM_Yawjoint.velocity);
		osDelay(1);
	}
}
