#include "Mycan/Mycan.h"
#include "Damiao/damiao.h"
//#include "iwdg.h"
motor_feedback Chassis_M3508[6];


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
	FDCANl_FilterConfig.IdType=FDCAN_STANDARD_ID;//˱׼IDCANֻб׼ID//ţü·CAN012.
	FDCANl_FilterConfig.FilterIndex =0;
	FDCANl_FilterConfig.FilterType= FDCAN_FILTER_MASK;//Maskģʽ ƽID1ID2
	FDCANl_FilterConfig.FilterConfig=FDCAN_FILTER_TO_RXFIFO0;//ѡĸFIFOգCubeMXFIF01͸ĳFDCANFILTER TO RXFIFO1
	FDCANl_FilterConfig.FilterID1= 0x00000000;//УֻҪID20x00000000Ͳ˵κID
	FDCANl_FilterConfig.FilterID2=0x00000000;//
	
	HAL_FDCAN_ConfigFilter(&hfdcan1,&FDCANl_FilterConfig); 
	//õCAN1
	HAL_FDCAN_ConfigGlobalFilter(&hfdcan1, FDCAN_REJECT, FDCAN_REJECT, FDCAN_REJECT_REMOTE,FDCAN_REJECT_REMOTE);
	
//	HAL_FDCAN_Start(&hfdcan1);
//	//CAN1ȫֹˣǿ
//	HAL_FDCAN_ActivateNotification(&hfdcan1,FDCAN_IT_RX_FIFO0_NEW_MESSAGE,0);
	//FIFO0ݽж
	//ʹCAN1
}

void CanFD2_FilterConfig(void)
{
	FDCAN_FilterTypeDef FDCAN2_FilterConfig;
	FDCAN2_FilterConfig.IdType=FDCAN_STANDARD_ID;//˱׼IDCANֻб׼ID//ţü·CAN012.
	FDCAN2_FilterConfig.FilterIndex =0;
	FDCAN2_FilterConfig.FilterType= FDCAN_FILTER_MASK;//Maskģʽ ƽID1ID2
	FDCAN2_FilterConfig.FilterConfig=FDCAN_FILTER_TO_RXFIFO0;//ѡĸFIFOգCubeMXFIF01͸ĳFDCANFILTER TO RXFIFO1
	FDCAN2_FilterConfig.FilterID1= 0x00000000;//УֻҪID20x00000000Ͳ˵κID
	FDCAN2_FilterConfig.FilterID2=0x00000000;//
	
	HAL_FDCAN_ConfigFilter(&hfdcan2,&FDCAN2_FilterConfig); 
	//õCAN2
	HAL_FDCAN_ConfigGlobalFilter(&hfdcan2,FDCAN_REJECT,FDCAN_REJECT,FDCAN_REJECT_REMOTE,FDCAN_REJECT_REMOTE);
	
//	HAL_FDCAN_Start(&hfdcan2);
//	//CAN1ȫֹˣǿ
//	HAL_FDCAN_ActivateNotification(&hfdcan2, FDCAN_IT_RX_FIFO0_NEW_MESSAGE, 0);
//	//FIFO0ݽж

	//ʹCAN1
}

void CanFD3_FilterConfig(void)
{
	FDCAN_FilterTypeDef FDCANl_FilterConfig;
	FDCANl_FilterConfig.IdType=FDCAN_STANDARD_ID;//˱׼IDCANֻб׼ID//ţü·CAN012.
	FDCANl_FilterConfig.FilterIndex =0;
	FDCANl_FilterConfig.FilterType= FDCAN_FILTER_MASK;//Maskģʽ ƽID1ID2
	FDCANl_FilterConfig.FilterConfig=FDCAN_FILTER_TO_RXFIFO1;//ѡĸFIFOգCubeMXFIF01͸ĳFDCANFILTER TO RXFIFO1
	FDCANl_FilterConfig.FilterID1= 0x00000000;//УֻҪID20x00000000Ͳ˵κID
	FDCANl_FilterConfig.FilterID2=0x00000000;//
	
	HAL_FDCAN_ConfigFilter(&hfdcan3,&FDCANl_FilterConfig); 
	//õCAN1
	HAL_FDCAN_ConfigGlobalFilter(&hfdcan3, FDCAN_REJECT, FDCAN_REJECT, FDCAN_REJECT_REMOTE,FDCAN_REJECT_REMOTE);
//	
//	HAL_FDCAN_Start(&hfdcan3);
//	//CAN1ȫֹˣǿ
//	HAL_FDCAN_ActivateNotification(&hfdcan3,FDCAN_IT_RX_FIFO1_NEW_MESSAGE,0);
	//FIFO0ݽж
	
	//ʹCAN
}

/**
************************************************************************
* @brief:      	bsp_can_init(void)
* @param:       void
* @retval:     	void
* @details:    	CAN ʹ
************************************************************************
**/
void bsp_can_init(void)
{
	
	MX_FDCAN1_Init();
	MX_FDCAN2_Init();
	MX_FDCAN3_Init();
	CanFD1_FilterConfig();
	CanFD2_FilterConfig();
	CanFD3_FilterConfig();
	HAL_FDCAN_Start(&hfdcan1);                               //FDCAN
	HAL_FDCAN_Start(&hfdcan2);
	HAL_FDCAN_Start(&hfdcan3);
	HAL_FDCAN_ActivateNotification(&hfdcan1, FDCAN_IT_RX_FIFO0_NEW_MESSAGE, 0);
	HAL_FDCAN_ActivateNotification(&hfdcan2, FDCAN_IT_RX_FIFO0_NEW_MESSAGE, 0);
	HAL_FDCAN_ActivateNotification(&hfdcan3, FDCAN_IT_RX_FIFO1_NEW_MESSAGE, 0);

	/* Enable error status notifications (Bus-Off / Error Passive / Warning) */
	HAL_FDCAN_ActivateNotification(&hfdcan1, FDCAN_IT_BUS_OFF, 0);
	HAL_FDCAN_ActivateNotification(&hfdcan2, FDCAN_IT_BUS_OFF, 0);
	HAL_FDCAN_ActivateNotification(&hfdcan3, FDCAN_IT_BUS_OFF, 0);
	HAL_FDCAN_ActivateNotification(&hfdcan1, FDCAN_IT_ERROR_PASSIVE, 0);
	HAL_FDCAN_ActivateNotification(&hfdcan2, FDCAN_IT_ERROR_PASSIVE, 0);
	HAL_FDCAN_ActivateNotification(&hfdcan3, FDCAN_IT_ERROR_PASSIVE, 0);
	HAL_FDCAN_ActivateNotification(&hfdcan1, FDCAN_IT_ERROR_WARNING, 0);
	HAL_FDCAN_ActivateNotification(&hfdcan2, FDCAN_IT_ERROR_WARNING, 0);
	HAL_FDCAN_ActivateNotification(&hfdcan3, FDCAN_IT_ERROR_WARNING, 0);
}

/**
************************************************************************
* @brief:      	fdcanx_send_data(FDCAN_HandleTypeDef *hfdcan, uint16_t id, uint8_t *data, uint32_t len)
* @param:       hfdcanFDCAN
* @param:       idCAN豸ID
* @param:       data͵
* @param:       len͵ݳ
* @retval:     	void
* @details:    	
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
		return 1;//
	return 0;	
}

/**
************************************************************************
* @brief:      	fdcanx_send_data(FDCAN_HandleTypeDef *hfdcan, uint16_t id, uint8_t *data, uint32_t len)
* @param:       hfdcanFDCAN
* @param:       idCAN豸ID
* @param:       data͵
* @param:       len͵ݳ
* @retval:     	void
* @details:    	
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
			return 1;//
	return 0;	
}

void HAL_FDCAN_RxFifo0Callback(FDCAN_HandleTypeDef *hfdcan, uint32_t RxFifo0ITs)
{	
	switch((uint32_t)(hfdcan->Instance))
	{
//		HAL_IWDG_Refresh(&hiwdg1);
		case(FDCAN1_BASE):
			HAL_FDCAN_GetRxMessage(&hfdcan1, FDCAN_RX_FIFO0, &FDCAN1_RxFrame.Header, FDCAN1_RxFrame.Data);
			switch(FDCAN1_RxFrame.Header.Identifier)
			{
				case 0x201:
					get_motor_measure(&Chassis_M3508[0], FDCAN1_RxFrame.Data);//
					break;
				case 0x202:
					get_motor_measure(&Chassis_M3508[1], FDCAN1_RxFrame.Data);//
					break;
				case 0x203:
					get_motor_measure(&Chassis_M3508[2], FDCAN1_RxFrame.Data);//
					break;
				case 0x204:
					get_motor_measure(&Chassis_M3508[3], FDCAN1_RxFrame.Data)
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
					DM_get_motor_measure(DM_Supporting_Wheel[0], FDCAN2_RxFrame.Data, 12.5f, 10, 28.0f);//
					break;
				case 0x12:
					DM_get_motor_measure(DM_Supporting_Wheel[1], FDCAN2_RxFrame.Data, 3.141593f, 10, 28.0f);//
					break;
				case 0x201:
					get_motor_measure(&Chassis_M3508[4], FDCAN2_RxFrame.Data);
					break;
				default:
					break;
			}
			break;
		default:
			break;
	}
}
void HAL_FDCAN_RxFifo1Callback(FDCAN_HandleTypeDef *hfdcan, uint32_t RxFifo0ITs)
{
	if(hfdcan == &hfdcan3)
	{
		HAL_FDCAN_GetRxMessage(&hfdcan3, FDCAN_RX_FIFO1, &FDCAN3_RxFrame.Header, FDCAN3_RxFrame.Data);
		switch(FDCAN3_RxFrame.Header.Identifier)
			{
				case 0x11:
					DM_get_motor_measure(DM_ARM_Yawjoint, FDCAN3_RxFrame.Data, 3.141593f, 45.0f, 54.0f);
					break;
				case 0x13:
					DM_get_motor_measure(DM_Supporting_Wheel[2], FDCAN3_RxFrame.Data, 3.141593f, 10, 28.0f);//
					break;
				case 0x14:
					DM_get_motor_measure(DM_Supporting_Wheel[3], FDCAN3_RxFrame.Data, 12.5f, 10, 28.0f);//
					break;
				case 0x202:
					get_motor_measure(&Chassis_M3508[5], FDCAN3_RxFrame.Data);
					break;
				default:
					break;
			}
	}
}

/* ========================================================================== */
/*                     FDCAN Error Handling                                   */
/* ========================================================================== */

/* FDCAN error state tracking (for user monitoring) */
FDCAN_ErrorState_t g_fdcan_error_state[3];

/**
  * @brief  FDCAN Error Status Callback - called on Bus-Off/ErrorPassive/ErrorWarning
  *         This is the CRITICAL callback that catches Bus-Off events.
  * @param  hfdcan: FDCAN handle
  * @param  ErrorStatusITs: indicates which error status triggered
  */
void HAL_FDCAN_ErrorStatusCallback(FDCAN_HandleTypeDef *hfdcan, uint32_t ErrorStatusITs)
{
  uint8_t bus_index = 0;

  /* Determine which FDCAN bus */
  if (hfdcan->Instance == FDCAN1)
    bus_index = 0;
  else if (hfdcan->Instance == FDCAN2)
    bus_index = 1;
  else if (hfdcan->Instance == FDCAN3)
    bus_index = 2;
  else
    return;

  /* Track error status */
  if ((ErrorStatusITs & FDCAN_IT_BUS_OFF) != 0U)
  {
    g_fdcan_error_state[bus_index].bus_off_cnt++;
    g_fdcan_error_state[bus_index].is_bus_off = 1;

    /*
     * M_CAN Bus-Off recovery: hardware sets CCCR.INIT automatically.
     * Recovery requires clearing INIT via software (HAL_FDCAN_Start).
     * Flag is set here; actual recovery runs in FDCAN_BusHealthCheck()
     * from task context, since Stop/Start are not ISR-safe.
     */
  }

  if ((ErrorStatusITs & FDCAN_IT_ERROR_PASSIVE) != 0U)
  {
    g_fdcan_error_state[bus_index].error_passive_cnt++;
  }

  if ((ErrorStatusITs & FDCAN_IT_ERROR_WARNING) != 0U)
  {
    g_fdcan_error_state[bus_index].error_warning_cnt++;
  }
}

/**
  * @brief  FDCAN Error Callback - called on protocol errors (stuff/form/ack/bit/CRC)
  * @param  hfdcan: FDCAN handle
  * @param  Error: error code from HAL
  */
void HAL_FDCAN_ErrorCallback(FDCAN_HandleTypeDef *hfdcan)
{
  uint8_t bus_index = 0;

  if (hfdcan->Instance == FDCAN1)
    bus_index = 0;
  else if (hfdcan->Instance == FDCAN2)
    bus_index = 1;
  else if (hfdcan->Instance == FDCAN3)
    bus_index = 2;
  else
    return;

  g_fdcan_error_state[bus_index].protocol_err_cnt++;

  /* Log last error code for debugging (from hfdcan->ErrorCode) */
  g_fdcan_error_state[bus_index].last_error_code = hfdcan->ErrorCode;
}

/**
  * @brief  Periodically check FDCAN bus health and attempt recovery if needed.
  *         Call this from a low-priority task (e.g. chassis task) every 100ms.
  *         ABOM should handle auto-recovery, but this is a software fallback.
  */
/**
  * @brief  Periodically check all FDCAN buses. If Bus-Off is flagged
  *         (by ErrorStatusCallback ISR), execute recovery sequence.
  *         Call from task context every ~100ms.
  */
void FDCAN_BusHealthCheck(void)
{
  /* FDCAN1 */
  if (g_fdcan_error_state[0].is_bus_off)
  {
    FDCAN_CheckAndRecover(&hfdcan1);
    g_fdcan_error_state[0].is_bus_off = 0;
  }
  /* FDCAN2 */
  if (g_fdcan_error_state[1].is_bus_off)
  {
    FDCAN_CheckAndRecover(&hfdcan2);
    g_fdcan_error_state[1].is_bus_off = 0;
  }
  /* FDCAN3 */
  if (g_fdcan_error_state[2].is_bus_off)
  {
    FDCAN_CheckAndRecover(&hfdcan3);
    g_fdcan_error_state[2].is_bus_off = 0;
  }
}
