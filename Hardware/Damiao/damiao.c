#include "main.h"

/**
  ****************************(C) COPYRIGHT 2025 POLARBEAR****************************
  * @file      damiao.c
  * @brief     DM-J4310-2EC驱动
  * @note
  * @history
  *  Version	Date		Author		Modification
  *  V1.0.0     2023/11/15  mr.fanxudong    1. done
  *  V2.0.0     2025/5/26	Lo2xKK		    1. optimize
  *  V2.1.0		2026/1/8    jiajihua		1. FDCAN
  @verbatim
  ==============================================================================

  ==============================================================================
  @endverbatim
  ****************************(C) COPYRIGHT 2023 POLARBEAR****************************
 */
//该版本适配FDCAN非普通CAN但可与普通CAN通信正常使用
 /**
CAN ID 与 MasterID的配置建议
当我们需要对这些ID进行修改时我们需要理解它们代表的含义：
- CAN ID: 给电机发送数据的ID
- Master ID：电机反馈回来数据的ID
为了可以达到更好的控制效果，可以遵循以下几点建议： 
- 最好 Master ID 大于 CAN ID && Master ID 各不相同 ，此设置无需插入延时，可有效提高控制频率。            //例如CAN ID为0x01，Master ID为0x11
- 在无法保证 条件1 的情况下，在发送命令时插入200us以上的延时，也可有效预防总线错误、掉帧 以及死机问题。    //一定注意！！！！！
https://gl1po2nscb.feishu.cn/wiki/MZ32w0qnnizTpOkNvAZcJ9SlnXb   //达妙飞书云
 */

 #include "Damiao/damiao.h"
 
dam_struct DM_Supporting_Wheel[4];
dam_struct DM_ARM_Yawjoint;

 /**使能模式
  * @brief  这里对ID为0x02、0x03、0x04的3个电机进行依次使能，在对电机进行控制前进行使能 */
 void Motor_enable(FDCAN_HandleTypeDef *hcanx, uint16_t CAN_DAM_ID)
 {
   uint8_t Data_Enable[8] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFC}; // 电机使能命令
   fdcanx_send_data(hcanx, CAN_DAM_ID, Data_Enable,8);						   // 为了方便一次对多个电机和多种模式下的电机进行初始化，如不需要可以进行删改
 }
 /**失能模式
  * @brief  这里对ID为0x02、0x03、0x04的3个电机进行依次使能，在对电机进行控制后进行失能 */
 void Motor_disable(FDCAN_HandleTypeDef *hcanx, uint16_t CAN_DAM_ID)
 {
   uint8_t Data_disable[8] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFD}; // 电机失能命令
   fdcanx_send_data(hcanx, CAN_DAM_ID, Data_disable,8);							// 为了方便一次对多个电机和多种模式下的电机进行失能，如不需要可以进行删改。
 }
 /**零点模式
  * @brief  这里对ID为0x02、0x03、0x04的3个电机进行依次“保存位置零点”帧属于控制帧，帧 ID 如前所述 */
 void Motor_Save_zero(FDCAN_HandleTypeDef *hcanx, uint16_t CAN_DAM_ID)
 {
   uint8_t Data_Save_zero[8] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFE}; // 电机零点设置命令
   fdcanx_send_data(hcanx, CAN_DAM_ID, Data_Save_zero,8);							  // 为了方便一次对多个电机和多种模式下的电机进行零点设置，如不需要可以进行删改。
 }
 
 /**清除错误模式
  * @brief  这里对ID为0x02、0x03、0x04的3个电机进行电机出现过热等错误时，发送“清除”命令可以清除错误，“清除”帧属于控制帧 */
  void Motor_clear(FDCAN_HandleTypeDef *hcanx, uint16_t CAN_DAM_ID)
  {
    uint8_t Data_clear[8]={0xFF,0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFB};		//电机数据清零命令
    fdcanx_send_data(hcanx, CAN_DAM_ID, Data_clear,8);						// 为了方便一次对多个电机和多种模式下的电机进行数据清除，如不需要可以进行删改。
  }
 
 /**
  * @brief  采用浮点数据等比例转换成整数
  * @param  x_int     	要转换的无符号整数
  * @param  x_min      目标浮点数的最小值
  * @param  x_max    	目标浮点数的最大值
  * @param  bits      	无符号整数的位数
  */
 float uint_to_float(int x_int, float x_min, float x_max, int bits)
 {
   /// converts unsigned int to float, given range and number of bits ///
   float span = x_max - x_min;
   float offset = x_min;
   return ((float)x_int) * span / ((float)((1 << bits) - 1)) + offset;
 }
 
 /**
  * @brief  将浮点数转换为无符号整数
  * @param  x     			要转换的浮点数
  * @param  x_min      浮点数的最小值
  * @param  x_max    	浮点数的最大值
  * @param  bits      	无符号整数的位数
  */
 
 int float_to_uint(float x, float x_min, float x_max, int bits)
 {
   /// Converts a float to an unsigned int, given range and number of bits///
   float span = x_max - x_min;
   float offset = x_min;
   return (int)((x - offset) * ((float)((1 << bits) - 1)) / span);
 }
 
 /**
  * @brief  MIT模式控下控制帧
  * @param  hcan   CAN的句柄
  * @param  ID     数据帧的ID
  * @param  _pos   位置给定
  * @param  _vel   速度给定
  * @param  _KP    位置比例系数
  * @param  _KD    位置微分系数
  * @param  _torq  转矩给定值
  */
 void MIT_CtrlMotor(FDCAN_HandleTypeDef *hcan, uint16_t id, float _pos, float _vel, float _KP, float _KD, float _torq)
{
    FDCAN_TxHeaderTypeDef TxHeader;
    uint8_t TxData[8];
    uint16_t pos_tmp, vel_tmp, kp_tmp, kd_tmp, tor_tmp;
    
    // 数据转换（假设这些函数已实现）
    pos_tmp = float_to_uint(_pos, P_MIN, P_MAX, 16);
    vel_tmp = float_to_uint(_vel, V_MIN, V_MAX, 12);
    kp_tmp = float_to_uint(_KP, KP_MIN, KP_MAX, 12);
    kd_tmp = float_to_uint(_KD, KD_MIN, KD_MAX, 12);
    tor_tmp = float_to_uint(_torq, T_MIN, T_MAX, 12);

    // 配置发送消息头
	TxHeader.Identifier=id;
    TxHeader.IdType=FDCAN_STANDARD_ID;
    TxHeader.TxFrameType=FDCAN_DATA_FRAME;
	TxHeader.DataLength = 8;
	TxHeader.ErrorStateIndicator=FDCAN_ESI_ACTIVE;
    TxHeader.BitRateSwitch=FDCAN_BRS_ON;
    TxHeader.FDFormat=FDCAN_FD_CAN;
    TxHeader.TxEventFifoControl=FDCAN_NO_TX_EVENTS;
    TxHeader.MessageMarker=0;
	
    // 数据打包到TxData数组
    TxData[0] = (pos_tmp >> 8);
    TxData[1] = pos_tmp;
    TxData[2] = (vel_tmp >> 4);
    TxData[3] = ((vel_tmp & 0xF) << 4) | (kp_tmp >> 8);
    TxData[4] = kp_tmp;
    TxData[5] = (kd_tmp >> 4);
    TxData[6] = ((kd_tmp & 0xF) << 4) | (tor_tmp >> 8);
    TxData[7] = tor_tmp;

    // HAL库发送函数
    // HAL库发送函数 (with retry on TX FIFO full)
    if (HAL_FDCAN_AddMessageToTxFifoQ(hcan, &TxHeader, TxData) != HAL_OK)
    {
      HAL_FDCAN_AddMessageToTxFifoQ(hcan, &TxHeader, TxData);
    }
}
 
 /**
  * @brief  位置速度模式控下控制帧
  * @param  hcan   CAN的句柄
  * @param  ID     数据帧的ID
  * @param  _pos   位置给定
  * @param  _vel   速度给定
  */
 void PosSpeed_CtrlMotor(FDCAN_HandleTypeDef *hcan, uint16_t id, float _pos, float _vel)
{
    FDCAN_TxHeaderTypeDef TxHeader;
    uint8_t TxData[8];
    uint8_t *pbuf, *vbuf;
    
    pbuf = (uint8_t *)&_pos;
    vbuf = (uint8_t *)&_vel;

    // 配置发送消息头
    TxHeader.Identifier=id;
    TxHeader.IdType=FDCAN_STANDARD_ID;
    TxHeader.TxFrameType=FDCAN_DATA_FRAME;
	TxHeader.DataLength = 8;
	TxHeader.ErrorStateIndicator=FDCAN_ESI_ACTIVE;
    TxHeader.BitRateSwitch=FDCAN_BRS_ON;
    TxHeader.FDFormat=FDCAN_FD_CAN;
    TxHeader.TxEventFifoControl=FDCAN_NO_TX_EVENTS;
    TxHeader.MessageMarker=0;

    // 数据打包到TxData数组
    TxData[0] = *pbuf;
    TxData[1] = *(pbuf + 1);
    TxData[2] = *(pbuf + 2);
    TxData[3] = *(pbuf + 3);
    TxData[4] = *vbuf;
    TxData[5] = *(vbuf + 1);
    TxData[6] = *(vbuf + 2);
    TxData[7] = *(vbuf + 3);

    // HAL库发送函数 (with retry on TX FIFO full)
    if (HAL_FDCAN_AddMessageToTxFifoQ(hcan, &TxHeader, TxData) != HAL_OK)
    {
      HAL_FDCAN_AddMessageToTxFifoQ(hcan, &TxHeader, TxData);
    }
}
 
 /**
  * @brief  速度模式控下控制帧
  * @param  hcan   CAN的句柄
  * @param  ID     数据帧的ID
  * @param  _vel   速度给定
  */
 void Speed_CtrlMotor(FDCAN_HandleTypeDef *hcan, uint16_t ID, float _vel)
{
    FDCAN_TxHeaderTypeDef TxHeader;
    uint8_t TxData[4];
    uint8_t *vbuf;
    
    vbuf = (uint8_t *)&_vel;

    // 配置发送消息头
    TxHeader.Identifier=ID;
    TxHeader.IdType=FDCAN_STANDARD_ID;
    TxHeader.TxFrameType=FDCAN_DATA_FRAME;
	  TxHeader.DataLength = 8;
	  TxHeader.ErrorStateIndicator=FDCAN_ESI_ACTIVE;
    TxHeader.BitRateSwitch=FDCAN_BRS_ON;
    TxHeader.FDFormat=FDCAN_FD_CAN;
    TxHeader.TxEventFifoControl=FDCAN_NO_TX_EVENTS;
    TxHeader.MessageMarker=0;

    // 数据打包到TxData数组
    TxData[0] = *vbuf;
    TxData[1] = *(vbuf + 1);
    TxData[2] = *(vbuf + 2);
    TxData[3] = *(vbuf + 3);

    // HAL库发送函数 (with retry on TX FIFO full)
    if (HAL_FDCAN_AddMessageToTxFifoQ(hcan, &TxHeader, TxData) != HAL_OK)
    {
      HAL_FDCAN_AddMessageToTxFifoQ(hcan, &TxHeader, TxData);
    }
}

  
