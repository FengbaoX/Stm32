#ifndef __UART_BSP_H__
#define __UART_BSP_H__

#include "main.h"

#define rc_deadline_limit(input, output, dealine)        \
    {                                                    \
        if ((input) > (dealine) || (input) < -(dealine)) \
        {                                                \
            (output) = (input);                          \
        }                                                \
        else                                             \
        {                                                \
            (output) = 0;                                \
        }                                                \
    }

#define SBUS_RX_BUF_NUM 36u

#define RC_FRAME_LENGTH 18u

#define RC_CH_VALUE_MIN ((uint16_t)364)
#define RC_CH_VALUE_OFFSET ((uint16_t)1024)
#define RC_CH_VALUE_MAX ((uint16_t)1684)

/* ----------------------- RC Switch Definition----------------------------- */
#define RC_SW_UP ((uint16_t)1)
#define RC_SW_MID ((uint16_t)3)
#define RC_SW_DOWN ((uint16_t)2)
#define switch_is_down(s) (s == RC_SW_DOWN)
#define switch_is_mid(s) (s == RC_SW_MID)
#define switch_is_up(s) (s == RC_SW_UP)
/* ----------------------- PC Key Definition-------------------------------- */


//S1 S2 通道
#define 	ModeChannel_R 		0
#define 	ModeChannel_L 		1

#define stop_mode 0
#define remote_mode 1
#define pc_mode 2
#define aim_mode 3

extern uint8_t Q_Flag;
extern uint8_t E_Flag;
extern uint8_t F_Flag;
extern uint8_t G_Flag;
extern uint8_t R_Flag;
extern uint8_t V_Flag;
extern uint8_t X_Flag;
extern uint8_t Z_Flag;
extern uint8_t C_Flag;
extern uint8_t B_Flag;
extern uint8_t MOU_LEFT_F;
extern uint8_t MOU_RIGH_F;
extern uint8_t Shift_Flag;
extern uint8_t Ctrl_Flag;
extern uint8_t W_Flag;
extern uint8_t A_Flag;
extern uint8_t S_Flag;
extern uint8_t D_Flag;
extern uint8_t Keypad0_Flag;
extern uint8_t Keypad1_Flag;
extern uint8_t SBUS_rx_buf[2][SBUS_RX_BUF_NUM];

/* ----------------------- Data Struct ------------------------------------- */
typedef struct __attribute__((packed))
{
    struct __attribute__((packed))
    {
        int16_t ch[5];
        char s[2];
    } rc;
	struct __attribute__((packed))
    {
        int16_t x;
        int16_t y;
        int16_t z;
        uint8_t press_l;
        uint8_t press_r;
    } mouse;
	struct __attribute__((packed))
    {
        uint16_t v;
    } key;

} RC_ctrl_t;
//控制模式枚举：遥控器/键鼠控制/停止控制
typedef enum
{
    RUN_STOP = 1,
    KEYMOUSE_INPUT = 2,
    REMOTE_INPUT = 3,
} remote_mode_e;

extern RC_ctrl_t rc_ctrl;


typedef enum
{
	No_Force_mode = 0,
	Follow_mode = 1,
	Separation_mode,
	PC_Control,
	Arm_mode,
	Cheak_mode,
} rc_mode_t;

typedef struct {
    uint16_t counter[16];  // 16个按键的计数器
    uint16_t max_count[16]; // 每个按键的触发阈值
    uint8_t auto_reset[16]; // 是否自动复位
} Key_Counter_t;

#define KEY_PRESSED_OFFSET_W ((uint16_t)1 << 0)
#define KEY_PRESSED_OFFSET_S ((uint16_t)1 << 1)
#define KEY_PRESSED_OFFSET_A ((uint16_t)1 << 2)
#define KEY_PRESSED_OFFSET_D ((uint16_t)1 << 3)
#define KEY_PRESSED_OFFSET_SHIFT ((uint16_t)1 << 4)//Shift
#define KEY_PRESSED_OFFSET_CTRL ((uint16_t)1 << 5)//Ctrl
#define KEY_PRESSED_OFFSET_Q ((uint16_t)1 << 6)
#define KEY_PRESSED_OFFSET_E ((uint16_t)1 << 7)
#define KEY_PRESSED_OFFSET_R ((uint16_t)1 << 8)//R键
#define KEY_PRESSED_OFFSET_F ((uint16_t)1 << 9)//F键(小键盘)
#define KEY_PRESSED_OFFSET_G ((uint16_t)1 << 10)//G键
#define KEY_PRESSED_OFFSET_Z ((uint16_t)1 << 11)
#define KEY_PRESSED_OFFSET_X ((uint16_t)1 << 12)
#define KEY_PRESSED_OFFSET_C ((uint16_t)1 << 13)
#define KEY_PRESSED_OFFSET_V ((uint16_t)1 << 14)//
#define KEY_PRESSED_OFFSET_B ((uint16_t)1 << 15)
//#define KEY_PRESSED_OFFSET_KEYPAD0 ((uint16_t)1 << 16)
//#define KEY_PRESSED_OFFSET_KEYPAD1 ((uint16_t)1 << 17)
/* 鼠标按键状态
   按为1，没按为0*/
#define    IF_MOUSE_PRESSED_LEFT    (rc_ctrl.mouse.press_l == 1)
#define    IF_MOUSE_PRESSED_RIGH    (rc_ctrl.mouse.press_r == 1)


/* 键盘按键状态
   对应按键按下时，按位逻辑真值为1，否则为0 */
#define    IF_KEY_PRESSED         (  rc_ctrl.key.v  )
#define    IF_KEY_PRESSED_W       ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_W)    != 0 )
#define    IF_KEY_PRESSED_S       ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_S)    != 0 )
#define    IF_KEY_PRESSED_A       ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_A)    != 0 )
#define    IF_KEY_PRESSED_D       ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_D)    != 0 )
#define    IF_KEY_PRESSED_Q       ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_Q)    != 0 )
#define    IF_KEY_PRESSED_E       ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_E)    != 0 )
#define    IF_KEY_PRESSED_G       ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_G)    != 0 )
#define    IF_KEY_PRESSED_X       ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_X)    != 0 )
#define    IF_KEY_PRESSED_Z       ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_Z)    != 0 )
#define    IF_KEY_PRESSED_C       ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_C)    != 0 )
#define    IF_KEY_PRESSED_B       ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_B)    != 0 )
#define    IF_KEY_PRESSED_V       ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_V)    != 0 )
#define    IF_KEY_PRESSED_F       ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_F)    != 0 )
#define    IF_KEY_PRESSED_R       ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_R)    != 0 )
#define    IF_KEY_PRESSED_CTRL    ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_CTRL) != 0 )
#define    IF_KEY_PRESSED_SHIFT   ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_SHIFT) != 0 )
//#define    IF_KEY_PRESSED_KEYPAD0   ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_KEYPAD0) != 0 )
//#define    IF_KEY_PRESSED_KEYPAD1   ( (rc_ctrl.key.v & KEY_PRESSED_OFFSET_KEYPAD1) != 0 )
void Key_Counter_Update(void);
void Set_Key_Max_Count(uint8_t key_ID, uint16_t max_count, uint8_t auto_reset);
void remote_control_init(void);
void RC_IdleCallback(void);
void D_BUS_Init(void);
void RC_IdleCallback(void);
void SBUS_TO_RC(volatile const uint8_t *sbus_buf, RC_ctrl_t *rc_ctrl);
void RC_MODE_CONTROL(void);

extern rc_mode_t Infantry_Mode;
extern uint16_t Botton_Flag;
extern Key_Counter_t Key_Counter;
#endif /*__UART_BSP_H__ */

