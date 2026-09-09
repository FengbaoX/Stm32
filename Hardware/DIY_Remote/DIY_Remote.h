#ifndef __DIY_REMOTE_H_
#define __DIY_REMOTE_H_

#include "stdint.h"
#define is_NewRemote 0
#define MAX_RX_BUFFER_SIZE 64  // 根据实际需求调整
#define CRC8_INIT 0xFF        // 根据实际CRC8算法调整
#define CRC16_INIT 0xFFFF     // 根据实际CRC16算法调整

// 数据帧结构体定义
typedef struct {
    // 帧头
    uint8_t header1;  // 0xA9
    uint8_t header2;  // 0x53
    
    // 摇杆通道数据 (11位，范围364-1684，中值1024)
    int16_t right_stick_h;    // 通道0 - 右摇杆水平
    int16_t right_stick_v;    // 通道1 - 右摇杆垂直  
    int16_t left_stick_v;     // 通道2 - 左摇杆垂直
    int16_t left_stick_h;     // 通道3 - 左摇杆水平
    
    // 开关和按钮
    uint8_t mode_switch;       // 挡位切换开关: 0=C, 1=N, 2=S
    uint8_t pause_button;      // 暂停按键: 0=未按下, 1=按下
    uint8_t custom_btn_left;   // 左自定义按键: 0=未按下, 1=按下
    uint8_t custom_btn_right;  // 右自定义按键: 0=未按下, 1=按下
    
    // 其他控制
    int16_t dial;             // 拨轮位置 (范围364-1684，中值1024)
    uint8_t trigger;           // 扳机键: 0=未按下, 1=按下
    
    // 鼠标数据
    int16_t mouse_x;           // 鼠标X轴移动速度 (-32768~32767)
    int16_t mouse_y;           // 鼠标Y轴移动速度 (-32768~32767)
    int16_t mouse_z;           // 鼠标滚轮速度 (-32768~32767)
    
    // 鼠标按键
    uint8_t mouse_left;        // 鼠标左键: 0=未按下, 1=按下
    uint8_t mouse_right;       // 鼠标右键: 0=未按下, 1=按下
    uint8_t mouse_middle;      // 鼠标中键: 0=未按下, 1=按下
    
    // 键盘按键 (16位位图)
    uint16_t keyboard;         // 每个bit对应一个按键
    
    // CRC校验
    uint16_t crc;
} VTM_RemoteData;

typedef union FP32STATE
{	
	float f_data;
	uint8_t s[4];
} fp32data;

typedef struct
{
fp32data data[2];
} mt6816_measure_t;

typedef struct
{
	mt6816_measure_t mt6816[7];
	float Ref_Angle[7];
	float Error_Angle[7];
	uint16_t Key;
}DIY_Rommte_StructDef;

extern uint8_t DIY_Remote_Data[2][64];
extern VTM_RemoteData vtm_CTRL;
extern DIY_Rommte_StructDef mapping_joints;
void Remote_Ctrl_Init(void);
void Remote_CtrlCallback(void);
#endif
