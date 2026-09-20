#include "judgement_info/judgement_info.h"
#include "CRC/protocol.h"
#include "string.h"
#include "Judge_task/Judge_task.h"

/*****************系统数据定义**********************/
ext_game_status_t        GameState;                  //0x0001
ext_game_result_t        GameResult;                 //0x0002
ext_game_robot_HP_t      GameRobotSurvivors;         //0x0003
//! 已删除: ext_dart_status_t DartStatus;            //0x0004 (2026协议已移除)

ext_event_data_t         EventData;                  //0x0101
//! 已删除: ext_supply_projectile_action_t SupplyProjectileAction;     //0x0102 (2026协议已移除)
//! 已删除: ext_supply_projectile_booking_t SupplyProjectileBooking;   //0x0103 (2026协议已移除)
ext_referee_warning_t    RefereeWarning;             //0x0104
ext_dart_remaining_time_t RartRemainingTime;         //0x0105

ext_game_robot_status_t  GameRobotStat;              //0x0201
ext_power_heat_data_t    PowerHeatData;              //0x0202
ext_game_robot_pos_t     GameRobotPos;               //0x0203
ext_buff_t               BuffMusk;                   //0x0204
//! 已删除: aerial_robot_energy_t AerialRobotEnergy; //0x0205 (2026协议已移除)
ext_robot_hurt_t         RobotHurt;                  //0x0206
ext_shoot_data_t         ShootData;                  //0x0207
ext_projectile_allowance_t PillData;                 //0x0208
ext_rfid_status_t        RfidStatus;                 //0x0209
ext_dart_client_cmd_t    DartClientCmd;              //0x020A
ext_ground_robot_position_t GroundRobotPosition;     //0x020B
ext_radar_mark_data_t    RadarMarkData;              //0x020C
ext_sentry_info_t        DentryInfo;                 //0x020D
ext_radar_info_t         RadarInfo;                  //0x020E

// 新增2026协议数据结构
ext_custom_robot_data_t  CostomRobotData;            //0x0302
ext_map_command_t        MapCommand;                 //0x0303
ext_remote_control_t     RemoteControl;              //0x0304
ext_map_robot_data_t     MapRobotData;               //0x0305
ext_custom_client_data_t CustomClientData;           //0x0306
ext_map_data_t           MapData;                    //0x0307
ext_custom_info_t        CustomInfo;                 //0x0308
ext_robot_custom_data_t  RobotCustomData;            //0x0309
ext_robot_custom_data_2_t RobotCustomData2;          //0x0310 (新增)
ext_robot_custom_data_3_t RobotCustomData3;          //0x0311 (新增)

// 新增图传信道设置
ext_set_image_route_t    SetImageRoute;              //0x0F01
ext_query_image_route_t  QueryImageRoute;            //0x0F02

// 新增雷达无线链路数据
ext_radar_robot_position_t RadarRobotPosition;       //0x0A01
ext_radar_robot_HP_t      RadarRobotHP;              //0x0A02
ext_radar_robot_ammo_t    RadarRobotAmmo;            //0x0A03
ext_radar_team_status_t   RadarTeamStatus;           //0x0A04
ext_radar_robot_buff_t    RadarRobotBuff;            //0x0A05
ext_radar_interference_key_t RadarInterferenceKey;   //0x0A06

/**用户发送**/
ext_SendClientData_t     ShowData;                   //客户端信息
ext_CommunatianData_t    CommuData;                  //队友通信信息
/****************************************************/

uint8_t Judge_Self_ID;      //当前机器人的ID
uint16_t Judge_SelfClient_ID; //发送者机器人对应的客户端ID
uint16_t cmd_id;

void judgement_data_handler(uint8_t *p_frame)
{
    frame_header_t *p_header = (frame_header_t*)p_frame;
    memcpy(p_header, p_frame, HEADER_LEN);

    uint16_t data_length = p_header->data_length;    //数据长度
    cmd_id = *(uint16_t *)(p_frame + HEADER_LEN);    //命令
    uint8_t *data_addr = p_frame + HEADER_LEN + CMD_LEN; //数据地址
    switch (cmd_id)
    {
        case ID_game_state:         //0x0001
            memcpy(&GameState, data_addr, data_length);
            break;

        case ID_game_result:        //0x0002
            memcpy(&GameResult, data_addr, data_length);
            break;

        case ID_game_robot_HP:      //0x0003
            memcpy(&GameRobotSurvivors, data_addr, data_length);
            break;

        case ID_event_data:         //0x0101
            memcpy(&EventData, data_addr, data_length);
            break;
        
        case ID_referee_warning:    //0x0104
            memcpy(&RefereeWarning, data_addr, data_length);
            break;
        
        case ID_dart_remaining_time: //0x0105
            memcpy(&RartRemainingTime, data_addr, data_length);
            break;
        
        case ID_game_robot_state:   //0x0201
            memcpy(&GameRobotStat, data_addr, data_length);
            break;

        case ID_power_heat_data:    //0x0202
            memcpy(&PowerHeatData, data_addr, data_length);
            break;

        case ID_game_robot_pos:     //0x0203
            memcpy(&GameRobotPos, data_addr, data_length);
            break;

        case ID_buff_musk:          //0x0204
            memcpy(&BuffMusk, data_addr, data_length);
            break;
        
        case ID_robot_hurt:         //0x0206
            memcpy(&RobotHurt, data_addr, data_length);
            break;

        case ID_shoot_data:         //0x0207
            memcpy(&ShootData, data_addr, data_length);
            break;
        
        case ID_projectile_allowance: //0x0208
            memcpy(&PillData, data_addr, data_length);
            break;
        
        case ID_rfid_status:        //0x0209
            memcpy(&RfidStatus, data_addr, data_length);
            break;
        
        case ID_dart_client_cmd:    //0x020A
            memcpy(&DartClientCmd, data_addr, data_length);
            break;
        
        case ID_ground_robot_position: //0x020B
            memcpy(&GroundRobotPosition, data_addr, data_length);
            break;
        
        case ID_radar_mark_data:    //0x020C
            memcpy(&RadarMarkData, data_addr, data_length);
            break;
        
        case ID_sentry_info:        //0x020D
            memcpy(&DentryInfo, data_addr, data_length);
            break;
        
        case ID_radar_info:         //0x020E
            memcpy(&RadarInfo, data_addr, data_length);
            break;
        
        case ID_custom_robot_data:  //0x0302
            memcpy(&CostomRobotData, data_addr, data_length);
            break;
        
        case ID_map_command:        //0x0303
            memcpy(&MapCommand, data_addr, data_length);
            break;
        
        case ID_remote_control:     //0x0304
            memcpy(&RemoteControl, data_addr, data_length);
            break;
        
        case ID_map_robot_data:     //0x0305
            memcpy(&MapRobotData, data_addr, data_length);
            break;
        
        case ID_custom_client_data: //0x0306
            memcpy(&CustomClientData, data_addr, data_length);
            break;
        
        case ID_map_data:           //0x0307
            memcpy(&MapData, data_addr, data_length);
            break;
        
        case ID_custom_info:        //0x0308
            memcpy(&CustomInfo, data_addr, data_length);
            break;
        
        case ID_robot_custom_data:  //0x0309
            memcpy(&RobotCustomData, data_addr, data_length);
            break;
        
        case ID_robot_custom_client_data: //0x0310 (新增)
            memcpy(&RobotCustomData2, data_addr, data_length);
            break;
	  
	  case ID_client_custom_robot_data: //0x0311 (新增)
	      memcpy(&RobotCustomData3, data_addr, data_length);
	      break;
        
        case ID_set_transfer_image_route1: //0x0F01 (新增)
            memcpy(&SetImageRoute, data_addr, data_length);
            break;
        
        case ID_set_transfer_image_route2: //0x0F02 (新增)
            memcpy(&QueryImageRoute, data_addr, data_length);
            break;
        
        case ID_radar_robot_position: //0x0A01 (新增)
            memcpy(&RadarRobotPosition, data_addr, data_length);
            break;
        
        case ID_radar_robot_HP:     //0x0A02 (新增)
            memcpy(&RadarRobotHP, data_addr, data_length);
            break;
        
        case ID_radar_robot_ammo:   //0x0A03 (新增)
            memcpy(&RadarRobotAmmo, data_addr, data_length);
            break;
        
        case ID_radar_team_status:  //0x0A04 (新增)
            memcpy(&RadarTeamStatus, data_addr, data_length);
            break;
        
        case ID_radar_robot_buff:   //0x0A05 (新增)
            memcpy(&RadarRobotBuff, data_addr, data_length);
            break;
        
        case ID_radar_interference_key: //0x0A06 (新增)
            memcpy(&RadarInterferenceKey, data_addr, data_length);
            break;
        
        default: 
            break;
    }
}

/**
  * @brief  判断自己红蓝方
  * @param  void
  * @retval RED   BLUE
  */
bool Color;
bool is_red_or_blue(void)
{
    Judge_Self_ID = GameRobotStat.robot_id; //读取当前机器人ID
    
    if(Judge_Self_ID > 11)
    {
        return BLUE;
    }
    else 
    {
        return RED;
    }
}
    
/**
  * @brief  判断自身ID，选择客户端ID
  * @param  void
  * @retval void
  */
void determine_ID(void)
{
    Color = is_red_or_blue();
    if (Color == RED)  // 红方阵营
    {
        if (Judge_Self_ID <= 6) 
        {
            Judge_SelfClient_ID = 0x0100 + Judge_Self_ID;
        }
    } 
    else if (Color == BLUE)  // 蓝方阵营
    {
        int internal_id = Judge_Self_ID - 100;
        if (internal_id <= 6) 
        {
            Judge_SelfClient_ID = 0x0164 + internal_id;
        }
    }
}

// 如果需要保留原有的发送函数，请根据以下示例进行修改
// 注意：2026协议中机器人交互数据（0x0301）的格式没有变化，但需要注意数据长度限制

#if 0  // 可以暂时禁用原有发送函数，根据实际需求修改

/**
  * @brief  上传自定义数据
  * @param  void
  * @retval void
  * @attention  数据打包,打包完成后通过串口发送到裁判系统
  */
#define send_max_len     200
unsigned char CliendTxBuffer[send_max_len];
void JUDGE_Show_Data(void)
{
    static u8 datalength,i;
    uint8_t judge_led = 0xff;//初始化led为全绿
    
    determine_ID();//判断发送者ID和其对应的客户端ID
    
    ShowData.txFrameHeader.SOF = 0xA5;    //帧头
    ShowData.txFrameHeader.DataLength = sizeof(ext_robot_interaction_data_t) + sizeof(client_show_data_t);   //字节长度
    ShowData.txFrameHeader.Seq = 0;

    memcpy(CliendTxBuffer, &ShowData.txFrameHeader, sizeof(xFrameHeader));//写入帧头数据
    append_crc8_check_sum(CliendTxBuffer, sizeof(xFrameHeader));//写入帧头CRC8校验码

    ShowData.CmdID = 0x0301;        //官方规定
    
    ShowData.dataFrameHeader.data_cmd_id = 0xD180;//发给客户端的cmd,官方固定
    ShowData.dataFrameHeader.sender_id   = Judge_Self_ID;//发送者的ID
    ShowData.dataFrameHeader.receiver_id = Judge_SelfClient_ID;//客户端的ID

    ShowData.clientData.data1 = 111.1f;
    ShowData.clientData.data2 = 222.2f;
    ShowData.clientData.data3 = 333.3f;
    
    // LED状态设置（示例）
    if(1) {                     
        judge_led &= 0xfe; //第1位置0,变红
    } else {
        judge_led |= 0x01; //第1位置1
    }
    
    if(1) {
        judge_led &= 0xfd; //第2位置0,变红
    } else {
        judge_led |= 0x02; //第2位置1
    }
    
    if(1) {
        judge_led &= 0xfb; //第3位置0,变红
    } else {
        judge_led |= 0x04; //第3位置1
    }
    
    if(1) {
        judge_led &= 0xf7; //第4位置0,变红
    } else {
        judge_led |= 0x08; //第4位置1
    }
    
    ShowData.clientData.mask = judge_led; //0~5位  0红灯,1绿灯
    
    //打包写入数据段
    memcpy(    
            CliendTxBuffer + 5, 
            (uint8_t*)&ShowData.CmdID, 
            (sizeof(ShowData.CmdID) + sizeof(ShowData.dataFrameHeader) + sizeof(ShowData.clientData))
            );    
        
    append_crc16_check_sum(CliendTxBuffer, sizeof(ShowData));//写入数据段CRC16校验码        
    
    datalength = sizeof(ShowData); 
    
    for(i = 0; i < datalength; i++)
    {
        USART_SendData(USART1, (uint16_t)CliendTxBuffer[i]);
        while(USART_GetFlagStatus(Uhe trigger.
	Value changes require server confirmation; each change increments by 1SART1, USART_FLAG_TC) == RESET);
    }         
}

/**
  * @brief  发送数据给队友
  * @param  void
  * @retval void
  */
#define Teammate_max_len     200
unsigned char TeammateTxBuffer[Teammate_max_len];
bool Send_Color = 0;
uint16_t send_time = 0;
void Send_to_Teammate(void)
{
    static u8 datalength,i;
    
    Send_Color = is_red_or_blue();             
    
    memset(TeammateTxBuffer, 0, 200);
    
    CommuData.txFrameHeader.SOF = 0xA5;
    CommuData.txFrameHeader.DataLength = sizeof(ext_robot_interaction_data_t) + sizeof(robot_interactive_data_t);
    CommuData.txFrameHeader.Seq = 0;
    memcpy(TeammateTxBuffer, &CommuData.txFrameHeader, sizeof(xFrameHeader));
    append_crc8_check_sum(TeammateTxBuffer, sizeof(xFrameHeader));    
    
    CommuData.CmdID = 0x0301;
    
    CommuData.dataFrameHeader.sender_id = Judge_Self_ID; //发送者的ID
    
    CommuData.dataFrameHeader.data_cmd_id = 0x0292; //在0x0200-0x02ff之间选择
    
    CommuData.dataFrameHeader.receiver_id = 107; //接收者ID（哨兵蓝色107）
    
    CommuData.interactData.data[0] = 0; //发送的内容
    
    memcpy(TeammateTxBuffer + 5, (uint8_t *)&CommuData.CmdID, 
           (sizeof(CommuData.CmdID) + sizeof(CommuData.dataFrameHeader) + sizeof(CommuData.interactData)));        
    append_crc16_check_sum(TeammateTxBuffer, sizeof(CommuData));
    
    datalength = sizeof(CommuData); 

    for(i = 0; i < datalength; i++)
    {
        USART_SendData(USART1, (uint16_t)TeammateTxBuffer[i]);
        while(USART_GetFlagStatus(USART1, USART_FLAG_TC) == RESET);
    }     

}

#endif
