#include "Bsp_DBUS/uart_bsp.h"
#include "string.h"
#include "usart.h"
#define RC_CHANNAL_ERROR_VALUE 700			//遥控器出错数据上限
rc_mode_t Infantry_Mode = No_Force_mode;
uint16_t Last_Button_Flag = 0;				//上次按键状态记录
RC_ctrl_t rc_ctrl; 							//遥控数据结构体
Key_Counter_t Key_Counter;					//按键结构体
uint8_t SBUS_rx_buf[2][SBUS_RX_BUF_NUM];	//接收原始数据，为18个字节，给了36个字节长度，防止DMA传输越界
volatile uint8_t current_rx_buf_index = 0; 	//当前使用的缓冲区索引
static int16_t RC_abs(int16_t value);
// 遥控器处理函数


static void RC_restart(uint16_t dma_buf_num)
{
//    HAL_UART_DMAStop(&huart2);
//    HAL_UART_Receive_DMA(&huart2, SBUS_rx_buf[0], dma_buf_num);
}
void D_BUS_Init()
{
//	HAL_UART_Receive_DMA(&huart2, SBUS_rx_buf[current_rx_buf_index], SBUS_RX_BUF_NUM); // 接收完毕后重启
//	__HAL_LINKDMA(&huart2, hdmarx, hdma_usart2_rx);
//	__HAL_UART_ENABLE_IT(&huart2, UART_IT_IDLE);
}
// 判断遥控器数据是否出错。
uint8_t RC_data_is_error(void)
{
    // 使用了go to语句 方便出错统一处理遥控器变量数据归零
    if (RC_abs(rc_ctrl.rc.ch[0]) > RC_CHANNAL_ERROR_VALUE)
    {
        goto error;
    }

    if (RC_abs(rc_ctrl.rc.ch[1]) > RC_CHANNAL_ERROR_VALUE)
    {
        goto error;
    }

    if (RC_abs(rc_ctrl.rc.ch[2]) > RC_CHANNAL_ERROR_VALUE)
    {
        goto error;
    }

    if (RC_abs(rc_ctrl.rc.ch[3]) > RC_CHANNAL_ERROR_VALUE)
    {
        goto error;
    }

    if (rc_ctrl.rc.s[0] == 0)
    {
        goto error;
    }

    if (rc_ctrl.rc.s[1] == 0)
    {
        goto error;
    }

    return 0;

error:
    rc_ctrl.rc.ch[0] = 0;
    rc_ctrl.rc.ch[1] = 0;
    rc_ctrl.rc.ch[2] = 0;
    rc_ctrl.rc.ch[3] = 0;
    rc_ctrl.rc.ch[4] = 0;
    rc_ctrl.rc.s[0] = RC_SW_DOWN;
    rc_ctrl.rc.s[1] = RC_SW_DOWN;
    rc_ctrl.mouse.x = 0;
    rc_ctrl.mouse.y = 0;
    rc_ctrl.mouse.z = 0;
    rc_ctrl.mouse.press_l = 0;
    rc_ctrl.mouse.press_r = 0;
    rc_ctrl.key.v = 0;
    return 1;
}

static void RC_data_clean(RC_ctrl_t *rc_ctrl) // 掉线数据清零
{
    rc_ctrl->rc.ch[0] = 0;
    rc_ctrl->rc.ch[1] = 0;
    rc_ctrl->rc.ch[2] = 0;
    rc_ctrl->rc.ch[3] = 0;
    rc_ctrl->rc.ch[4] = 0;
    rc_ctrl->rc.s[0] = RC_SW_DOWN;
    rc_ctrl->rc.s[1] = RC_SW_DOWN;
    rc_ctrl->mouse.x = 0;
    rc_ctrl->mouse.y = 0;
    rc_ctrl->mouse.z = 0;
    rc_ctrl->mouse.press_l = 0;
    rc_ctrl->mouse.press_r = 0;
    rc_ctrl->key.v = 0;
}

void slove_RC_lost(void)
{
    RC_data_clean(&rc_ctrl); // 掉线数据清零
    RC_restart(SBUS_RX_BUF_NUM);
}

// 取正函数
static int16_t RC_abs(int16_t value)
{
    if (value > 0)
        return value;
    else
        return -value;
}

void SBUS_TO_RC(volatile const uint8_t *sbus_buf, RC_ctrl_t *rc_ctrl)
{
    if (sbus_buf == NULL || rc_ctrl == NULL)
    {
        return;
    }
	Last_Button_Flag = rc_ctrl->key.v;
    rc_ctrl->rc.ch[0] = (sbus_buf[0] | (sbus_buf[1] << 8)) & 0x07ff;                      //!< Channel 0
    rc_ctrl->rc.ch[1] = ((sbus_buf[1] >> 3) | (sbus_buf[2] << 5)) & 0x07ff;               //!< Channel 1
    rc_ctrl->rc.ch[2] = ((sbus_buf[2] >> 6) | (sbus_buf[3] << 2) | (sbus_buf[4] << 10)) & 0x07ff; //!< Channel 2
    rc_ctrl->rc.ch[3] = ((sbus_buf[4] >> 1) | (sbus_buf[5] << 7)) & 0x07ff;               //!< Channel 3
    rc_ctrl->rc.s[0] = ((sbus_buf[5] >> 4) & 0x0003);                                     //!< Switch left
    rc_ctrl->rc.s[1] = ((sbus_buf[5] >> 4) & 0x000C) >> 2;                                //!< Switch right
    rc_ctrl->mouse.x = sbus_buf[6] | (sbus_buf[7] << 8);                                  //!< Mouse X axis
    rc_ctrl->mouse.y = sbus_buf[8] | (sbus_buf[9] << 8);                                  //!< Mouse Y axis
    rc_ctrl->mouse.z = sbus_buf[10] | (sbus_buf[11] << 8);                                //!< Mouse Z axis
    rc_ctrl->mouse.press_l = sbus_buf[12];                                                //!< Mouse Left Is Press ?
    rc_ctrl->mouse.press_r = sbus_buf[13];                                                //!< Mouse Right Is Press ?
    rc_ctrl->key.v = sbus_buf[14] | (sbus_buf[15] << 8);                                  //!< KeyBoard value
    rc_ctrl->rc.ch[4] = sbus_buf[16] | (sbus_buf[17] << 8);                               // NULL  ?

    rc_ctrl->rc.ch[0] -= RC_CH_VALUE_OFFSET;
    rc_ctrl->rc.ch[1] -= RC_CH_VALUE_OFFSET;
    rc_ctrl->rc.ch[2] -= RC_CH_VALUE_OFFSET;
    rc_ctrl->rc.ch[3] -= RC_CH_VALUE_OFFSET;
    rc_ctrl->rc.ch[4] -= RC_CH_VALUE_OFFSET;
	
	RC_MODE_CONTROL();
	Key_Counter_Update();
}

// 空闲中断回调：切换缓冲区并解析数据
//void RC_IdleCallback(void) {

//	SBUS_TO_RC(SBUS_rx_buf[current_rx_buf_index], &rc_ctrl);
//  current_rx_buf_index = !current_rx_buf_index; // 切换缓冲区
//	HAL_UART_Receive_DMA(&huart2, SBUS_rx_buf[current_rx_buf_index], RC_FRAME_LENGTH);
//	RC_MODE_CONTROL();
//}

void RC_MODE_CONTROL()
{
    if (rc_ctrl.rc.ch[0] == -660 && rc_ctrl.rc.ch[1] == -660 && 
        rc_ctrl.rc.ch[2] == 660 && rc_ctrl.rc.ch[3] == -660) // 拨杆内八软件强制复位
    {
        __disable_irq();        // 禁用所有中断（等效于__set_FAULTMASK(1)）
        HAL_NVIC_SystemReset(); // 系统复位
    }
    if (rc_ctrl.rc.s[0] == RC_SW_MID)
    {
        if (rc_ctrl.rc.s[1] == RC_SW_DOWN)
            Infantry_Mode = Separation_mode;
        else if (rc_ctrl.rc.s[1] == RC_SW_MID)
            Infantry_Mode = Follow_mode;
        else if (rc_ctrl.rc.s[1] == RC_SW_UP)
            Infantry_Mode = Arm_mode;
    }
    else if (rc_ctrl.rc.s[0] == RC_SW_UP)
    {
        if (rc_ctrl.rc.s[1] == RC_SW_MID)
            Infantry_Mode = PC_Control;
        else
            Infantry_Mode = Cheak_mode;
    }
    else
        Infantry_Mode = No_Force_mode;
}
//按键等待
// 按键计数更新函数
void Key_Counter_Update(void)
{
    // 检测上升沿（按键按下）Last_Button_Flag = rc_ctrl->key.v;
    uint16_t key_pressed = rc_ctrl.key.v & (~Last_Button_Flag);
    
    for(int i = 0; i < 16; i++) {
        if(key_pressed & (1 << i)) {
            Key_Counter.counter[i]++;
            
            // 检查是否达到最大值
            if(Key_Counter.auto_reset[i] && 
               Key_Counter.counter[i] >= Key_Counter.max_count[i]) {
                Key_Counter.counter[i] = 0;
            }
        }
    }
}

// 获取指定按键计数值
uint16_t Get_Key_Counter(uint8_t key_ID)
{
    if(key_ID < 16) {
        return Key_Counter.counter[key_ID];
    }
    return 0;
}

// 设置按键最大值
void Set_Key_Max_Count(uint8_t key_ID, uint16_t max_count, uint8_t auto_reset)
{
    if(key_ID < 16) {
        Key_Counter.max_count[key_ID] = max_count;
        Key_Counter.auto_reset[key_ID] = auto_reset;
    }
}

// 手动清零指定按键计数器
void Reset_Key_Counter(uint8_t key_ID)
{
    if(key_ID < 16) {
        Key_Counter.counter[key_ID] = 0;
    }
}

void HAL_UART_ErrorCallback(UART_HandleTypeDef * huart)
{
	if(huart->Instance == UART5)
	{
//		HAL_UARTEx_ReceiveToIdle_DMA(&huart2, rx_buff, BUFF_SIZE*2); // 接收发生错误后重启
//		memset(rx_buff, 0, BUFF_SIZE);							   // 清除接收缓存		
	}
}
