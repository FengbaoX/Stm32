#include "Judge_task.h"
//#include "detect_task.h"

u8 Judge_Buffer[JUDGE_BUFFER_LEN];
uint8_t buffer[2][JUDGE_BUFFER_LEN] __attribute__((section(".dma_buffer"), aligned(32)));
Judge_FLAG Judge_Flag;
uint32_t judgeisTaskStack;
u8 Judge_RXIDX = 0;

void Judge_Init(void)
{
	__HAL_LINKDMA(&huart3, hdmarx, hdma_usart3_rx);
	HAL_UART_Receive_DMA(&huart3,buffer[0],100u); // 开启串口接收DMA
	__HAL_UART_ENABLE_IT(&huart3,UART_IT_IDLE);
}

//获取裁判系统数据
void Judge_Task(uint16_t Size)
{
	SCB_InvalidateDCache_by_Addr((uint32_t*)buffer[Judge_RXIDX], Size);
	for (uint32_t i = 0; i < Size; i++)
	{
		uint8_t byte = buffer[Judge_RXIDX][i];

		if (Judge_Flag.Flag == 0 && byte == FRAME_HEADER) // 帧头的第一个字节
		{
			Judge_Flag.Flag = 1;
			Judge_Buffer[0] = byte;
		}
		else if (Judge_Flag.Flag == 1)
		{
			Judge_Flag.Flag = 2;
			Judge_Buffer[1] = byte; // 高位长度
		}
		else if (Judge_Flag.Flag == 2)
		{
			Judge_Flag.Flag = 3;
			Judge_Buffer[2] = byte; // 低位长度
			Judge_Flag.data_len = (uint16_t)((byte << 8) | Judge_Buffer[1]) + LEN_CMDID + LEN_TAIL; // 数据总长度
			if (Judge_Flag.data_len > 100) // 数据超长
			{
				Judge_Flag.Flag = 0;
			}
		}
		else if (Judge_Flag.Flag == 3)
		{
			Judge_Flag.Flag = 4;
			Judge_Buffer[3] = byte; // 序列码
		}
		else if (Judge_Flag.Flag == 4)
		{
			Judge_Flag.Flag = 5;
			Judge_Buffer[4] = byte; // CRC8
			/* CRC校验 */
			if (verify_crc8_check_sum(Judge_Buffer, HEADER_LEN) != 0)
			{
				Judge_Flag.data_cnt = 0;
			}
			else
			{
				Judge_Flag.data_cnt = 0;
				Judge_Flag.Flag = 0; // 校验未通过
			}
		}
		else if (Judge_Flag.Flag == 5 && Judge_Flag.data_len > 0) // 开始接收数据
		{
			Judge_Flag.data_len--;
			Judge_Buffer[LEN_HEADER + Judge_Flag.data_cnt++] = byte;
			if (Judge_Flag.data_len == 0) // 表示所有数据接收完毕
			{
				Judge_Flag.Flag = 6;
			}
		}
		else
		{
			Judge_Flag.Flag = 0;
			Judge_Flag.data_len = 0;
			Judge_Flag.data_cnt = 0;
		}

		if (Judge_Flag.Flag == 6)
		{
			Judge_DataVerify(Judge_Buffer);   // 帧头出现异常，重新获取裁判系统数据
			Judge_Flag.Flag = 0;              // 数据接收完毕
			Judge_Flag.data_len = 0;
			Judge_Flag.data_cnt = 0;
		}
	}
	Judge_RXIDX = !Judge_RXIDX;
	HAL_UART_Receive_DMA(&huart3, buffer[Judge_RXIDX], 100u);
}


//裁判系统数据解析
void Judge_DataVerify(u8 *Buff)
{
	Dateframe_t *frame;
	if (Buff != NULL)
	{
		frame = (Dateframe_t *)Buff;
		//校验帧头+帧身+CRC校验  帧头CRC8  全帧CRC16
		if (verify_crc16_check_sum((uint8_t *)frame, HEADER_LEN + CMD_LEN + frame->FrameHeader.DataLength + CRC_LEN))
		{
			judgement_data_handler(Buff);  //通过校验后进入数据解析
		}
	}
}
