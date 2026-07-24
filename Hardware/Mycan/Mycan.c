#include "Mycan/Mycan.h"
#include "Damiao/damiao.h"

dam_struct	Joint1_Yaw1_DM8009;
dam_struct	Joint2_Pitch1_DM8009;
dam_struct	Joint3_Pitch2_DM8009;
dam_struct	Joint4_Roll1_DM4310;
dam_struct	Joint5_PitchOrYaw_DM4310;
motor_feedback Joint6_Roll_MG2006;
motor_feedback Gimbal_Yaw_MG6020;

FDCAN_RxFrame_TypeDef FDCAN1_RxFrame;
FDCAN_RxFrame_TypeDef FDCAN2_RxFrame;
FDCAN_RxFrame_TypeDef FDCAN3_RxFrame;

uint8_t bit8tofloat[4];

FDCAN_TxFrame_TypeDef FDCAN1TxFrame = {
  .hcan = &hfdcan1,
  .Header.IdType = FDCAN_STANDARD_ID, 
  .Header.TxFrameType = FDCAN_DATA_FRAME,
  .Header.DataLength = 8,
	.Header.ErrorStateIndicator =  FDCAN_ESI_ACTIVE,
  .Header.BitRateSwitch = FDCAN_BRS_OFF,
  .Header.FDFormat =  FDCAN_FD_CAN,           
  .Header.TxEventFifoControl =  FDCAN_NO_TX_EVENTS,  
  .Header.MessageMarker = 0,
};

FDCAN_TxFrame_TypeDef FDCAN2TxFrame = {
  .hcan = &hfdcan2,
  .Header.IdType = FDCAN_STANDARD_ID, 
  .Header.TxFrameType = FDCAN_DATA_FRAME,
  .Header.DataLength = 8,
	.Header.ErrorStateIndicator =  FDCAN_ESI_ACTIVE,
  .Header.BitRateSwitch = FDCAN_BRS_OFF,
  .Header.FDFormat =  FDCAN_FD_CAN,           
  .Header.TxEventFifoControl =  FDCAN_NO_TX_EVENTS,  
  .Header.MessageMarker = 0,
};

FDCAN_TxFrame_TypeDef FDCAN3TxFrame = {
  .hcan = &hfdcan3,
  .Header.IdType = FDCAN_STANDARD_ID, 
  .Header.TxFrameType = FDCAN_DATA_FRAME,
  .Header.DataLength = 8,
	.Header.ErrorStateIndicator =  FDCAN_ESI_ACTIVE,
  .Header.BitRateSwitch = FDCAN_BRS_OFF,
  .Header.FDFormat =  FDCAN_FD_CAN,           
  .Header.TxEventFifoControl =  FDCAN_NO_TX_EVENTS,  
  .Header.MessageMarker = 0,
};

void CanFD1_FilterConfig(void)
{
	FDCAN_FilterTypeDef FDCANl_FilterConfig;
	FDCANl_FilterConfig.IdType=FDCAN_STANDARD_ID;//过滤标准ID，经典CAN只有标准ID//过滤器编号，用几路CAN就依次类推0、1、2.
	FDCANl_FilterConfig.FilterIndex =0;
	FDCANl_FilterConfig.FilterType= FDCAN_FILTER_MASK;//过滤器Mask模式 关平到下面ID1、ID2的配置
	FDCANl_FilterConfig.FilterConfig=FDCAN_FILTER_TO_RXFIFO0;//选择哪个FIFO区接收，根据你CubeMX的配置来，FIF01就改成FDCANFILTER TO RXFIFO1
	FDCANl_FilterConfig.FilterID1= 0x00000000;//这个都行，只要ID2配置0x00000000就不会过滤调任何ID
	FDCANl_FilterConfig.FilterID2=0x00000000;//理由如上
	
	HAL_FDCAN_ConfigFilter(&hfdcan1,&FDCANl_FilterConfig); 
	//将上述配置到CAN1
	HAL_FDCAN_ConfigGlobalFilter(&hfdcan1, FDCAN_REJECT, FDCAN_REJECT, FDCAN_FILTER_REMOTE,FDCAN_FILTER_REMOTE);
	
	HAL_FDCAN_Start(&hfdcan1);
	//开启CAN1的全局过滤，就是开启过滤器
	HAL_FDCAN_ActivateNotification(&hfdcan1,FDCAN_IT_RX_FIFO0_NEW_MESSAGE,0);
	//打开FIFO0区的新数据接收中断
	//使能CAN1
}

void CanFD2_FilterConfig(void)
{
	FDCAN_FilterTypeDef FDCAN2_FilterConfig;
	FDCAN2_FilterConfig.IdType=FDCAN_STANDARD_ID;//过滤标准ID，经典CAN只有标准ID//过滤器编号，用几路CAN就依次类推0、1、2.
	FDCAN2_FilterConfig.FilterIndex =0;
	FDCAN2_FilterConfig.FilterType= FDCAN_FILTER_MASK;//过滤器Mask模式 关平到下面ID1、ID2的配置
	FDCAN2_FilterConfig.FilterConfig=FDCAN_FILTER_TO_RXFIFO0;//选择哪个FIFO区接收，根据你CubeMX的配置来，FIF01就改成FDCANFILTER TO RXFIFO1
	FDCAN2_FilterConfig.FilterID1= 0x00000000;//这个都行，只要ID2配置0x00000000就不会过滤调任何ID
	FDCAN2_FilterConfig.FilterID2=0x00000000;//理由如上
	
	HAL_FDCAN_ConfigFilter(&hfdcan2,&FDCAN2_FilterConfig); 
	//将上述配置到CAN2
	HAL_FDCAN_ConfigGlobalFilter(&hfdcan2,FDCAN_REJECT,FDCAN_REJECT,FDCAN_REJECT_REMOTE,FDCAN_REJECT_REMOTE);
	
	HAL_FDCAN_Start(&hfdcan2);
	//开启CAN1的全局过滤，就是开启过滤器
	HAL_FDCAN_ActivateNotification(&hfdcan2, FDCAN_IT_RX_FIFO0_NEW_MESSAGE, 0);
	//打开FIFO0区的新数据接收中断

	//使能CAN1
}

void CanFD3_FilterConfig(void)
{
	FDCAN_FilterTypeDef FDCAN3_FilterConfig;
	FDCAN3_FilterConfig.IdType=FDCAN_STANDARD_ID;//过滤标准ID，经典CAN只有标准ID//过滤器编号，用几路CAN就依次类推0、1、2.
	FDCAN3_FilterConfig.FilterIndex =0;
	FDCAN3_FilterConfig.FilterType= FDCAN_FILTER_MASK;//过滤器Mask模式 关平到下面ID1、ID2的配置
	FDCAN3_FilterConfig.FilterConfig=FDCAN_FILTER_TO_RXFIFO1;//选择哪个FIFO区接收，根据你CubeMX的配置来，FIF01就改成FDCANFILTER TO RXFIFO1
	FDCAN3_FilterConfig.FilterID1= 0x00000000;//这个都行，只要ID2配置0x00000000就不会过滤调任何ID
	FDCAN3_FilterConfig.FilterID2=0x00000000;//理由如上
	
	HAL_FDCAN_ConfigFilter(&hfdcan3,&FDCAN3_FilterConfig); 
	//将上述配置到CAN1
	HAL_FDCAN_ConfigGlobalFilter(&hfdcan3,FDCAN_REJECT,FDCAN_REJECT,FDCAN_REJECT_REMOTE,FDCAN_REJECT_REMOTE);
	
	HAL_FDCAN_Start(&hfdcan3);
	//开启CAN3的全局过滤，就是开启过滤器
	HAL_FDCAN_ActivateNotification(&hfdcan3,FDCAN_IT_RX_FIFO1_NEW_MESSAGE,0);
	//打开FIFO1区的新数据接收中断
	
	//使能CAN
}

/**
************************************************************************
* @brief:      	fdcanx_send_data(FDCAN_HandleTypeDef *hfdcan, uint16_t id, uint8_t *data, uint32_t len)
* @param:       hfdcan：FDCAN句柄
* @param:       id：CAN设备ID
* @param:       data：发送的数据
* @param:       len：发送的数据长度
* @retval:     	void
* @details:    	发送数据
************************************************************************
**/
uint8_t fdcanx_send_Motor(FDCAN_HandleTypeDef *hfdcan, uint16_t id, int16_t data1, int16_t data2, int16_t data3, int16_t data4)
{	
	static FDCAN_TxHeaderTypeDef TxFrame_motor;
	static uint8_t data[8];
	data[0] = data1>>8;
	data[1] = data1&0x00FF;
	data[2] = data2>>8;
	data[3] = data2&0x00FF;
	data[4] = data3>>8;
	data[5] = data3&0x00FF;
	data[6] = data4>>8;
	data[7] = data4&0x00FF;
    TxFrame_motor.Identifier=id;
    TxFrame_motor.IdType=FDCAN_STANDARD_ID;
    TxFrame_motor.TxFrameType=FDCAN_DATA_FRAME;
	TxFrame_motor.DataLength = 8u;
    TxFrame_motor.ErrorStateIndicator=FDCAN_ESI_ACTIVE;
    TxFrame_motor.BitRateSwitch=FDCAN_BRS_ON;
    TxFrame_motor.FDFormat=FDCAN_FD_CAN;
    TxFrame_motor.TxEventFifoControl=FDCAN_NO_TX_EVENTS;
    TxFrame_motor.MessageMarker=0;
 
	if(HAL_FDCAN_AddMessageToTxFifoQ(hfdcan, &TxFrame_motor, data)!=HAL_OK) 
		return 1;//发送
	return 0;	
}

/**
************************************************************************
* @brief:      	fdcanx_send_data(FDCAN_HandleTypeDef *hfdcan, uint16_t id, uint8_t *data, uint32_t len)
* @param:       hfdcan：FDCAN句柄
* @param:       id：CAN设备ID
* @param:       data：发送的数据
* @param:       len：发送的数据长度
* @retval:     	void
* @details:    	发送数据
************************************************************************
**/
uint8_t fdcanx_send_data(FDCAN_HandleTypeDef *hfdcan, uint16_t id, uint8_t *data, uint32_t len)
{	
	static FDCAN_TxHeaderTypeDef TxFrame;
    TxFrame.Identifier=id;
    TxFrame.IdType=FDCAN_STANDARD_ID;
    TxFrame.TxFrameType=FDCAN_DATA_FRAME;
	
	if(len<=8)
		TxFrame.DataLength = len;
	if(len==12)
		TxFrame.DataLength = FDCAN_DLC_BYTES_12;
	if(len==16)
		TxFrame.DataLength = FDCAN_DLC_BYTES_16;
	if(len==20)
		TxFrame.DataLength = FDCAN_DLC_BYTES_20;
	if(len==24)
		TxFrame.DataLength = FDCAN_DLC_BYTES_24;
	if(len==32)
		TxFrame.DataLength = FDCAN_DLC_BYTES_32;
	if(len==48)
		TxFrame.DataLength = FDCAN_DLC_BYTES_48;
	if(len==64)
		TxFrame.DataLength = FDCAN_DLC_BYTES_64;
	
    TxFrame.ErrorStateIndicator=FDCAN_ESI_ACTIVE;
    TxFrame.BitRateSwitch=FDCAN_BRS_ON;
    TxFrame.FDFormat=FDCAN_FD_CAN;
    TxFrame.TxEventFifoControl=FDCAN_NO_TX_EVENTS;
    TxFrame.MessageMarker=0;
 
	if(HAL_FDCAN_AddMessageToTxFifoQ(hfdcan, &TxFrame, data)!=HAL_OK) 
		if(HAL_FDCAN_AddMessageToTxFifoQ(hfdcan, &TxFrame, data)!=HAL_OK) 
			return 1;//发送
	return 0;	
}

void HAL_FDCAN_RxFifo0Callback(FDCAN_HandleTypeDef *hfdcan, uint32_t RxFifo0ITs)
{	
	switch((uint32_t)(hfdcan->Instance))
	{
		case(FDCAN1_BASE):
			HAL_FDCAN_GetRxMessage(&hfdcan1, FDCAN_RX_FIFO0, &FDCAN1_RxFrame.Header, FDCAN1_RxFrame.Data);
			switch(FDCAN1_RxFrame.Header.Identifier)
			{
				case 0x14:
					DM_get_motor_measure(Joint4_Roll1_DM4310, FDCAN1_RxFrame.Data, 3.151493f, 30.0f, 10.0f);//√
					break;
				case 0x15:
					DM_get_motor_measure(Joint5_PitchOrYaw_DM4310, FDCAN1_RxFrame.Data, 12.5f, 30.0f, 10.0f);//√
					break;
				case 0x201:
					get_motor_measure(&Joint6_Roll_MG2006, FDCAN1_RxFrame.Data)
					break;
				default:
					break;
			}
			break;
		
		
		
		
		
		
		case(FDCAN2_BASE):
			HAL_FDCAN_GetRxMessage(&hfdcan2, FDCAN_RX_FIFO0, &FDCAN2_RxFrame.Header, FDCAN2_RxFrame.Data);
			switch(FDCAN2_RxFrame.Header.Identifier)
			{
				case 0x11:
//					DM_get_motor_measure(Joint1_Yaw1_DM8009, FDCAN2_RxFrame.Data, 12.5f, 45.0f, 54.0f);//√
					break;
				case 0x12:
					DM_get_motor_measure(Joint2_Pitch1_DM8009, FDCAN2_RxFrame.Data, 12.5f, 45.0f, 54.0f);//√
					break;
				case 0x13:
					DM_get_motor_measure(Joint3_Pitch2_DM8009, FDCAN2_RxFrame.Data, 12.5f, 45.0f, 54.0f);//√
					break;
				case 0x251:
					break;
				default:
					break;
			}
			break;
		default:
			break;
	}
}
void HAL_FDCAN_RxFifo1Callback(FDCAN_HandleTypeDef *hfdcan, uint32_t RxFifo1ITs)
{
	if(hfdcan == &hfdcan3)
	{
		HAL_FDCAN_GetRxMessage(&hfdcan3, FDCAN_RX_FIFO1, &FDCAN3_RxFrame.Header, FDCAN3_RxFrame.Data);
		switch(FDCAN3_RxFrame.Header.Identifier)
		{
			case 0x205:
				get_motor_measure(&Gimbal_Yaw_MG6020,FDCAN3_RxFrame.Data)
				break;
			default:
				break;
		}
	}
}
