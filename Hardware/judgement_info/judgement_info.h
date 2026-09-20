/*
 *	@author	
 *	@date	2025/12/24

*/

#ifndef __JUDGEMENT_INFO_H__
#define __JUDGEMENT_INFO_H__

#include "stdint.h"
typedef uint8_t  u8;
#define JUDGE_25  25
#define JUDGE_2026 2026  // 2026协议版本标识
#define JUDGE_VERSION JUDGE_2026  // 根据需要切换协议版本

#if JUDGE_VERSION == JUDGE_2026  // 2026协议版本

// 帧头结构
#define LEN_HEADER 5      // 帧头长度
#define LEN_CMDID  2      // 命令ID长度
#define LEN_TAIL   2      // 帧尾CRC16

/* 数据发送（上行） */
/* 数据接收（下行） */
#define BLUE 0
#define RED  1

// 0x0301交互数据段大小
#define user_data_size 112  // 最大为112

/* 自定义帧头 */
typedef struct __attribute__((packed)){
    uint8_t  SOF;
    uint16_t DataLength;
    uint8_t  Seq;
    uint8_t  CRC8;
} xFrameHeader;

/*****************************************************************************
    命令ID、数据长度与通信链路说明

    命令码    数据段长度  说明                                    频率                      发送方/接收方                  通信链路

    0x00
    ID: 0x0001 Byte: 11   比赛状态数据                           固定1Hz                   裁判系统->全部机器人            裁判链路
    ID: 0x0002 Byte:  1   比赛结果数据                           比赛结束时发送            裁判系统->全部机器人            裁判链路
    ID: 0x0003 Byte: 16   机器人血量数据                         固定3Hz                   裁判系统->全部机器人            裁判链路
    //! 已删除: 0x0004 飞镖状态（飞镖相关）
    //! 已删除: 0x0005 ICRA AI挑战赛Buff/Debuff区状态

    0x01
    ID: 0x0101 Byte:  4   比赛事件数据                           固定1Hz                   裁判系统->全部机器人            裁判链路
    //! 已删除: 0x0102 补给站弹丸识别
    //! 已删除: 0x0103 补给站弹丸预约
    ID: 0x0104 Byte:  3   裁判警告信息                           发生判罚/取消时发送         裁判系统->违规机器人            裁判链路
                                                                                           其余时间以1Hz频率发送
    ID: 0x0105 Byte:  3   飞镖剩余时间                           固定1Hz                   裁判系统->全部机器人            裁判链路

    0x02
    ID: 0x0201 Byte: 13   机器人状态与电源管理                   固定10Hz                  裁判系统->全部机器人            裁判链路
    ID: 0x0202 Byte: 14   实时功率/热量/射击数据                 固定10Hz                  机器人模块->对应机器人          裁判链路
    ID: 0x0203 Byte: 12   机器人位置数据                         固定1Hz                   机器人模块->对应机器人          裁判链路
    ID: 0x0204 Byte:  8   机器人Buff/Debuff数据                  固定3Hz                   裁判系统->对应机器人            裁判链路
    //! 已删除: 0x0205 空中机器人能量状态
    ID: 0x0206 Byte:  1   伤害状态数据                           受伤时发送                机器人模块->对应机器人          裁判链路
    ID: 0x0207 Byte:  7   实时射击数据                           射击时发送                机器人模块->对应机器人          裁判链路
    ID: 0x0208 Byte:  8   弹丸剩余允许量                         固定10Hz                  裁判系统->英雄/工程/哨兵/空中   裁判链路
    ID: 0x0209 Byte:  5   机器人RFID状态                         固定3Hz                   裁判系统->装有RFID模块的机器人  裁判链路
    ID: 0x020A Byte:  6   飞镖机器人客户端指令                   固定3Hz                   裁判系统->飞镖机器人            裁判链路
    ID: 0x020B Byte: 40   地面机器人位置数据                     固定1Hz                   裁判系统->哨兵机器人            裁判链路
    ID: 0x020C Byte:  2   雷达标记进度数据                       固定1Hz                   裁判系统->雷达站               裁判链路
    ID: 0x020D Byte:  6   哨兵信息同步                           固定1Hz                   裁判系统->哨兵机器人            裁判链路
    ID: 0x020E Byte:  1   雷达站信息同步                         固定1Hz                   裁判系统->雷达站               裁判链路

    0x03
    ID: 0x0301 Byte:127   机器人间交互数据                       发送方决定，最大30Hz         -                           裁判链路
    ID: 0x0302 Byte: 30   自定义控制器数据接口                   发送方决定，最大30Hz         自定义控制器->选手端图传连接的机器人  图传链路
    ID: 0x0303 Byte: 15   客户端小地图交互数据                   选手端发送                  选手端->裁判系统->指定机器人    裁判链路
    ID: 0x0304 Byte: 12   键鼠遥控数据                           固定30Hz                   选手端->选手端图传连接的机器人  图传链路
    ID: 0x0305 Byte: 24   选手端小地图机器人数据                 最大5Hz                    雷达->裁判系统->选手端          裁判链路
    ID: 0x0306 Byte:  8   自定义控制器到选手端交互数据           发送方决定，最大30Hz         自定义控制器->选手端             -
    ID: 0x0307 Byte:103   选手端小地图哨兵数据                   最大1Hz                    哨兵/自动控制机器人->选手端     裁判链路
    ID: 0x0308 Byte: 34   选手端小地图机器人自定义信息           最大3Hz                    全部机器人->选手端              裁判链路
    ID: 0x0309 Byte: 30   自定义控制器接收机器人数据             最大10Hz                   全部机器人->自定义控制器(经选手端) 图传链路
    ID: 0x0310 Byte:150   机器人发送给自定义客户端               最大50Hz                   机器人->选手端->自定义客户端    图传链路

    0x0F
    ID: 0x0F01 Byte:1(请求)/1(响应)   设置图传信道              最大1Hz                    机器人/选手端                   图传链路
    ID: 0x0F02 Byte:0(请求)/1(响应)   查询当前图传信道          最大2Hz                    机器人/选手端                   图传链路

    0x0A（雷达独占通信链路）
    ID: 0x0A01 Byte:24    敌方机器人位置数据                     最大10Hz                   信号源->雷达站                 雷达独占
    ID: 0x0A02 Byte:12    敌方机器人血量信息                     最大10Hz                   信号源->雷达站                 雷达独占
    ID: 0x0A03 Byte:10    敌方机器人剩余弹丸信息                 最大10Hz                   信号源->雷达站                 雷达独占
    ID: 0x0A04 Byte: 8    敌方队伍状态信息                       最大10Hz                   信号源->雷达站                 雷达独占
    ID: 0x0A05 Byte:36    敌方机器人当前Buff效果                 最大10Hz                   信号源->雷达站                 雷达独占
    ID: 0x0A06 Byte: 6    敌方干扰解密密钥                       最大10Hz                   信号源->雷达站                 雷达独占
******************************************************************************/

// 命令ID枚举 - 用于判断接收到的数据类型
typedef enum {
    ID_game_state                 = 0x0001,  // 比赛状态数据
    ID_game_result                = 0x0002,  // 比赛结果数据
    ID_game_robot_HP              = 0x0003,  // 机器人血量数据
    //! 已删除: ID_game_dart_stauts = 0x0004
    //! 已删除: ID_game_ICRA_buff_t = 0x0005
    
    ID_event_data                 = 0x0101,  // 比赛事件数据
    //! 已删除: ID_supply_projectile_action = 0x0102
    //! 已删除: ID_supply_projectile_booking = 0x0103
    ID_referee_warning            = 0x0104,  // 裁判警告信息
    ID_dart_remaining_time        = 0x0105,  // 飞镖剩余时间
    
    ID_game_robot_state           = 0x0201,  // 机器人状态与电源管理数据
    ID_power_heat_data            = 0x0202,  // 实时功率/热量/射击数据
    ID_game_robot_pos             = 0x0203,  // 机器人位置数据
    ID_buff_musk                  = 0x0204,  // 机器人Buff/Debuff数据
    //! 已删除: ID_aerial_robot_energy = 0x0205
    ID_robot_hurt                 = 0x0206,  // 伤害状态数据
    ID_shoot_data                 = 0x0207,  // 实时射击数据
    ID_projectile_allowance       = 0x0208,  // 弹丸剩余允许量
    ID_rfid_status                = 0x0209,  // 机器人RFID状态
    ID_dart_client_cmd            = 0x020A,  // 飞镖机器人客户端指令
    ID_ground_robot_position      = 0x020B,  // 地面机器人位置数据
    ID_radar_mark_data            = 0x020C,  // 雷达标记进度数据
    ID_sentry_info                = 0x020D,  // 哨兵信息同步
    ID_radar_info                 = 0x020E,  // 雷达站信息同步
    
    ID_robot_interaction_data     = 0x0301,  // 机器人间交互数据
    ID_custom_robot_data          = 0x0302,  // 自定义控制器数据接口
    ID_map_command                = 0x0303,  // 客户端小地图交互数据
    ID_remote_control             = 0x0304,  // 键鼠遥控数据
    ID_map_robot_data             = 0x0305,  // 选手端小地图机器人数据
    ID_custom_client_data         = 0x0306,  // 自定义控制器到选手端交互数据
    ID_map_data                   = 0x0307,  // 选手端小地图哨兵数据
    ID_custom_info                = 0x0308,  // 选手端小地图机器人自定义信息
    ID_robot_custom_data          = 0x0309,  // 自定义控制器接收机器人数据
    ID_robot_custom_client_data   = 0x0310,  // 机器人发送给自定义客户端
    ID_client_custom_robot_data   = 0x0311,  // 自定义客户端发送自定义指令给机器人
    // 图传信道设置
    ID_set_transfer_image_route1  = 0x0F01,  // 设置图传信道
    ID_set_transfer_image_route2  = 0x0F02,  // 查询当前图传信道
    
    // 雷达独占通信链路命令
    ID_radar_robot_position       = 0x0A01,  // 敌方机器人位置数据
    ID_radar_robot_HP             = 0x0A02,  // 敌方机器人血量信息
    ID_radar_robot_ammo           = 0x0A03,  // 敌方机器人剩余弹丸信息
    ID_radar_team_status          = 0x0A04,  // 敌方队伍状态信息
    ID_radar_robot_buff           = 0x0A05,  // 敌方机器人当前Buff效果
    ID_radar_interference_key     = 0x0A06   // 敌方干扰解密密钥
} CmdID;


/* ID: 0x0001 Byte: 11 比赛状态数据 */
typedef struct __attribute__((packed)){
    uint8_t game_type : 4;          // bit 0-3: 比赛类型
    /*
    1: RoboMaster 机甲大师区域赛
    2: RoboMaster 机甲大师全国赛
    3: ICRA RoboMaster 高校人工智能挑战赛
    4: RoboMaster 机甲大师全国赛 3V3 对抗赛
    5: RoboMaster 机甲大师全国赛 全兵种对抗赛
    */
    uint8_t game_progress : 4;      // bit 4-7: 当前比赛阶段
    /*
    0: 未开始比赛
    1: 准备阶段
    2: 十秒倒计时自检阶段
    3: 进入倒计时
    4: 比赛中
    5: 比赛结算中
    */
    uint16_t stage_remain_time;     // 当前阶段剩余时间，单位：s
    uint64_t SyncTimeStamp;         // 机器人接收到指令的精确Unix时间戳，仅在收到NTP同步时有效
} ext_game_status_t;

/* ID: 0x0002 Byte: 1 比赛结果数据 */
typedef struct __attribute__((packed)){
    uint8_t winner;
    /*
    0: 平局
    1: 红方胜利
    2: 蓝方胜利
    */
} ext_game_result_t;

/* ID: 0x0003 Byte: 16 机器人血量数据 */
typedef struct  __attribute__((packed)){
    uint16_t ally_1_robot_HP;      // 己方1号英雄机器人血量
    uint16_t ally_2_robot_HP;      // 己方2号工程机器人血量
    uint16_t ally_3_robot_HP;      // 己方3号步兵机器人血量
    uint16_t ally_4_robot_HP;      // 己方4号步兵机器人血量
    uint16_t reserved;             // 预留位
    uint16_t ally_7_robot_HP;      // 己方7号哨兵机器人血量
    uint16_t ally_outpost_HP;      // 己方前哨站血量
    uint16_t ally_base_HP;         // 己方基地血量
} ext_game_robot_HP_t;

// //! 已删除: 0x0004 飞镖状态
// //! 已删除: 0x0005 ICRA AI挑战赛Buff/Debuff区状态

/* ID: 0x0101 Byte: 4 比赛事件数据 */
typedef struct  __attribute__((packed)){
    uint32_t self_supply_non_overlap : 1;   // bit 0: 己方非重叠补给区被占领状态，1为已占领
    uint32_t self_supply_overlap     : 1;   // bit 1: 己方重叠补给区被占领状态，1为已占领
    uint32_t self_supply_rmul        : 1;   // bit 2: 己方RMUL补给区被占领状态，1为已占领（仅RMUL）
    uint32_t small_energy_active     : 2;   // bit 3-4: 小型能量机关激活状态，0=未激活，1=已激活，2=正在激活
    uint32_t large_energy_active     : 2;   // bit 5-6: 大型能量机关激活状态，0=未激活，1=已激活，2=正在激活
    uint32_t central_high_status     : 2;   // bit 7-8: 中央高地占领状态，1为己方占领，2为敌方占领
    uint32_t trapezoid_high_status   : 2;   // bit 9-10: 梯形高地占领状态，1为已占领
    uint32_t dart_hit_time           : 9;   // bit 11-19: 敌方飞镖最近一次命中前哨站/基地的时间（0-420），默认为0
    uint32_t dart_hit_target_type    : 3;   // bit 20-22: 敌方飞镖最近一次命中的具体目标
    uint32_t center_point_status     : 2;   // bit 23-24: 中心点占领状态（仅RMUL）
    uint32_t own_fort_buff_status    : 2;   // bit 25-26: 己方堡垒Buff占领状态
    uint32_t own_outpost_buff_status : 2;   // bit 27-28: 己方前哨站Buff占领状态
    uint32_t own_base_buff_status    : 1;   // bit 29: 己方基地Buff占领状态
    uint32_t reserved                : 2;   // bit 30-31: 预留位
} ext_event_data_t;

// //! 已删除: 0x0102 补给站弹丸识别
// //! 已删除: 0x0103 补给站弹丸预约

/* ID: 0x0104 Byte: 3 裁判警告信息 */
typedef struct  __attribute__((packed)){
    uint8_t level;                 // 最近一次收到的裁判判罚等级
    /*
    1: 双方黄牌
    2: 黄牌
    3: 红牌
    4: 取消比赛资格
    */
    uint8_t offending_robot_id;    // 最近一次违规的机器人ID
    uint8_t count;                 // 对应判罚等级的违规次数
} ext_referee_warning_t;

/* ID: 0x0105 Byte: 3 飞镖剩余时间 */
typedef struct __attribute__((packed))
{
	uint8_t dart_remaining_time;	// 当前飞镖阶段剩余时间，单位：秒
//	uint16_t dart_info; 	
	uint16_t last_hit_target     : 3;
	/*
	bit 0-2: 最近一次飞镖命中的目标，
	         默认为0；
	         1 = 己方前哨站；
	         2 = 空中固定目标；
	         3 = 空中可移动固定目标；
	         4 = 空中移动目标；
	         5 = 空中阶段末移动目标
	*/
	uint16_t opponent_hit_count  : 3; // bit 3-5: 敌方飞镖命中目标累计次数，默认0，最大4
	uint16_t selected_target     : 3;
	/*
	bit 6-8: 当前选中的飞镖目标，
	         默认/未选择/选择前哨站 = 0；
	         选择空中固定目标 = 1；
	         选择空中可移动固定目标 = 2；
	         选择空中移动目标 = 3；
	         选择空中阶段末移动目标 = 4
	*/
	uint16_t reserved           : 7; // bit 9-15: 预留位
} ext_dart_remaining_time_t;

/* ID: 0x0201 Byte: 13 机器人状态与电源管理数据 */
typedef struct  __attribute__((packed)){
    uint8_t robot_id;                         // 机器人ID
    uint8_t robot_level;                      // 机器人等级
    uint16_t current_HP;                      // 机器人当前血量
    uint16_t maximum_HP;                      // 机器人血量上限
    uint16_t shooter_barrel_cooling_value;    // 1号发射机构枪管每秒冷却值
    uint16_t shooter_barrel_heat_limit;       // 1号发射机构枪管热量上限
    uint16_t chassis_power_limit;             // 机器人底盘功率上限
    uint8_t power_management_gimbal_output : 1;   // 云台电源输出
    uint8_t power_management_chassis_output : 1;  // 底盘电源输出
    uint8_t power_management_shooter_output : 1;  // 射击电源输出
} ext_game_robot_status_t;

/* ID: 0x0202 Byte: 14 实时底盘功率、缓冲能量与射击热量数据 */
typedef struct  __attribute__((packed)){
    uint16_t reserved1;                       // 预留位
    uint16_t reserved2;                       // 预留位
    float reserved3;                          // 预留位
    uint16_t buffer_energy;                  // 缓冲能量，单位：J
    uint16_t shooter_17mm_1_barrel_heat;     // 1号17mm发射机构枪管热量
    uint16_t shooter_42mm_barrel_heat;       // 42mm发射机构枪管热量
} ext_power_heat_data_t;

/* ID: 0x0203 Byte: 12 机器人位置数据 */
typedef struct __attribute__((packed)){
    float x;      // 机器人位置x坐标，单位：m
    float y;      // 机器人位置y坐标，单位：m
    float angle;  // 机器人IMU模块朝向，单位：弧度，正东为0
} ext_game_robot_pos_t;

/* ID: 0x0204 Byte: 8 机器人Buff数据 */
typedef struct __attribute__((packed))
{
	uint8_t recovery_buff; 	// 机器人回血Buff（百分比），值为10表示每秒恢复血量上限的10%
	uint16_t cooling_buff;   // 枪管冷却Buff（直接值），值为x表示冷却速率增加x/s
	uint8_t defence_buff;  	// 机器人防御Buff（百分比），值为50表示50%防御增益
	uint8_t vulnerability_buff;	// 机器人易伤Debuff（百分比），值为30表示-30%防御减益
	uint16_t attack_buff;   // 机器人攻击Buff（百分比），值为50表示50%攻击增益
//	uint8_t remaining_energy; 	// 机器人剩余能量值
    // bit 0-6: 机器人剩余能量值，二进制编码表示剩余能量阈值
    // 当机器人能量小于50%时，机器人模块默认发送0x80；机器人初始能量为100%
	uint8_t energy_ge125 : 1;  // bit0: 剩余能量>=125%时为1，否则为0
	uint8_t energy_ge100 : 1;  // bit1: 剩余能量>=100%时为1，否则为0
	uint8_t energy_ge50 : 1;   // bit2: 剩余能量>=50%时为1，否则为0
	uint8_t energy_ge30 : 1;   // bit3: 剩余能量>=30%时为1，否则为0
	uint8_t energy_ge15 : 1;   // bit4: 剩余能量>=15%时为1，否则为0
	uint8_t energy_ge5  : 1;   // bit5: 剩余能量>=5%时为1，否则为0
	uint8_t energy_ge1 : 1;    // bit6: 剩余能量>=1%时为1，否则为0

}ext_buff_t;

// //! 已删除: 0x0205 空中机器人能量状态

/* ID: 0x0206 Byte: 1 伤害状态数据 */
typedef struct __attribute__((packed))
{ 
	uint8_t armor_id : 4; 
	/*
	bit 0-3: 掉血原因 —— 装甲模块被弹丸攻击、碰撞或超射速导致；
	该4-bit值为装甲/碰撞模块的ID编号；
	其他原因掉血时，该值为0
	*/
	uint8_t hurt_type : 4; 
	/*
	bit 4-7: 血量变化类型；
	         0：装甲模块被弹丸攻击导致掉血；
	         1：装甲模块超射速导致掉血；
	         5：装甲模块碰撞导致掉血
	*/
} ext_robot_hurt_t; 


/* ID: 0x0207 Byte: 7 实时射击数据 */
typedef struct __attribute__((packed)){
    uint8_t bullet_type;          // 弹丸类型：bit 1: 17mm弹丸, bit 2: 42mm弹丸
    uint8_t shooter_number;       // 射击者ID：1=17mm发射机构#1, 2=预留, 3=42mm发射机构
    uint8_t launching_frequency;  // 当前射频，单位：Hz
    float initial_speed;          // 弹丸初速度，单位：m/s
} ext_shoot_data_t;

/* ID: 0x0208 Byte: 8 弹丸剩余允许量（发送频率：10Hz，所有机器人发送）*/			// 已更新至2023协议
typedef struct __attribute__((packed))
{
	uint16_t projectile_allowance_17mm;		// 17mm弹丸剩余允许发射量
	uint16_t projectile_allowance_42mm;		// 42mm弹丸剩余允许发射量
	uint16_t remaining_gold_coin;			// 剩余金币数量
	uint16_t fortress_buff_17mm_ammo_reserve;   // 堡垒Buff提供的额外17mm弹丸允许量（仅在实际占领堡垒时有效）
}ext_projectile_allowance_t;

/* ID: 0x0209 Byte: 5 机器人RFID状态 */
typedef struct __attribute__((packed))
{
//	uint32_t rfid_status;	// bit位值为1/0：是否检测到对应的RFID标签
	uint32_t		Own_base_pt				: 1;	// bit 0: 己方基地增益点
	uint32_t		Own_cir_hland_pt		: 1;	// bit 1: 己方圆形高地增益点
	uint32_t		Adv_cir_hland_pt		: 1;	// bit 2: 敌方圆形高地增益点
	uint32_t		Own_trapz_hland_pt		: 1;	// bit 3: 己方梯形高地增益点
	uint32_t		Adv_trapz_hland_pt		: 1;	// bit 4: 敌方梯形高地增益点
	uint32_t		Own_pre_ramp_jump_pt	: 1;	// bit 5: 己方斜坡飞跃点（坡前）
	uint32_t		Own_post_ramp_jump_pt	: 1;	// bit 6: 己方斜坡飞跃点（坡后）
	uint32_t		Adv_pre_ramp_jump_pt	: 1;	// bit 7: 敌方斜坡飞跃点（坡前）
	uint32_t		Adv_post_ramp_jump_pt	: 1;	// bit 8: 敌方斜坡飞跃点（坡后）
	uint32_t		Own_under_ctr_hland_pt	: 1;	// bit 9: 己方中央高地下方
	uint32_t		Own_above_ctr_hland_pt	: 1;	// bit 10: 己方中央高地上方
	uint32_t		Adv_under_ctr_hland_pt	: 1;	// bit 11: 敌方中央高地下方
	uint32_t		Adv_above_ctr_hland_pt	: 1;	// bit 12: 敌方中央高地上方
	uint32_t		Own_under_highway_pt	: 1;	// bit 13: 己方公路下方
	uint32_t		Own_above_highway_pt	: 1;	// bit 14: 己方公路上方
	uint32_t		Adv_under_highway_pt	: 1;	// bit 15: 敌方公路下方
	uint32_t		Adv_above_highway_pt	: 1;	// bit 16: 敌方公路上方
	uint32_t		Own_fortress_pt			: 1;	// bit 17: 己方堡垒增益点
	uint32_t		Own_outpost_pt			: 1;	// bit 18: 己方前哨站增益点
	uint32_t		Own_sup_non_ovlp_ex_rmul: 1;	// bit 19: 己方非重叠补给区/RMUL补给区
	uint32_t		Own_sup_ovlp_ex			: 1;	// bit 20: 己方重叠补给区
	uint32_t		Own_assemble_pt	: 1;	// bit 21: 己方集合点
	uint32_t		Adv_assemble_pt	: 1;	// bit 22: 敌方集合点
	uint32_t		Central_boost_point_RMUL: 1;	// bit 23: 中央增益点（仅RMUL）
	uint32_t		Adv_fortress_pt			: 1;	// bit 24: 敌方堡垒增益点
	uint32_t          Adv_outpost_pt                : 1;  // bit 25: 敌方前哨站增益点
	uint32_t          Own_under_road_tunnel_pt   : 1;     // bit 26: 己方公路隧道下方（己方侧）
	uint32_t          Own_middle_road_tunnel_pt  : 1;     // bit 27: 己方公路隧道中间（己方侧）
	uint32_t          Own_above_road_tunnel_pt   : 1;     // bit 28: 己方公路隧道上方（己方侧）
	uint32_t          Own_under_highway_tunnel_pt   : 1;  // bit 29: 己方梯形高地下方隧道
	uint32_t          Own_middle_highway_tunnel_pt  : 1;  // bit 30: 己方梯形高地中间隧道
	uint32_t          Own_above_highway_tunnel_pt   : 1;  // bit 31: 己方梯形高地上方隧道
	// 注意：RFID点位仅在激活时有效；若检测到对应RFID但未启用，对应值为0
	uint8_t          Adv_under_road_tunnel_pt   : 1;     // bit 0: 敌方公路隧道下方（敌方侧）
	uint8_t          Adv_middle_road_tunnel_pt  : 1;     // bit 1: 敌方公路隧道中间（敌方侧）
	uint8_t          Adv_above_road_tunnel_pt   : 1;     // bit 2: 敌方公路隧道上方（敌方侧）
	uint8_t          Adv_under_highway_tunnel_pt   : 1;  // bit 3: 敌方梯形高地下方隧道
	uint8_t          Adv_middle_highway_tunnel_pt  : 1;  // bit 4: 敌方梯形高地中间隧道
	uint8_t          Adv_above_highway_tunnel_pt   : 1;  // bit 5: 敌方梯形高地上方隧道
} ext_rfid_status_t;

/* ID: 0x020A Byte: 6 飞镖机器人客户端指令 */
typedef struct __attribute__((packed)){
    uint8_t dart_launch_opening_status;   // 当前飞镖发射站状态：0=已开启，1=关闭，2=正在开启或关闭中
    /*
	1：关闭
	2：正在开启或关闭中
	0：已开启
	*/
    uint8_t reserved;                     // 预留位
    uint16_t target_change_time;          // 飞镖剩余时间 when target was changed, unit: s
    uint16_t latest_launch_cmd_time;      // 飞镖剩余时间 when last valid launch command was confirmed, unit: s
} ext_dart_client_cmd_t;

/* ID: 0x020B Byte: 40 地面机器人位置数据 */
typedef struct __attribute__((packed)){
    float hero_x;          // 己方英雄机器人位置x坐标，单位：m
    float hero_y;          // 己方英雄机器人位置y坐标，单位：m
    float engineer_x;      // 己方工程机器人位置x坐标，单位：m
    float engineer_y;      // 己方工程机器人位置y坐标，单位：m
    float standard_3_x;    // 己方3号步兵机器人位置x坐标，单位：m
    float standard_3_y;    // 己方3号步兵机器人位置y坐标，单位：m
    float standard_4_x;    // 己方4号步兵机器人位置x坐标，单位：m
    float standard_4_y;    // 己方4号步兵机器人位置y坐标，单位：m
    float reserved1;        // 预留位
    float reserved2;        // 预留位
} ext_ground_robot_position_t;

/* 
	ID: 0x020C	Enemy robot armor vulnerable mark	
	For enemy robots: set to 1 when corresponding robot armor value >= 100; set to 0 when < 100
*/
typedef struct __attribute__((packed))
{
//	uint8_t mark_progress;
	uint16_t hero_vulnerable     : 1;  // bit0: 敌方1号英雄机器人已被标记
	uint16_t engineer_vulnerable : 1;  // bit1: 敌方2号工程机器人已被标记
	uint16_t infantry3_vulnerable: 1;  // bit2: 敌方3号步兵机器人已被标记
	uint16_t infantry4_vulnerable: 1;  // bit3: 敌方4号步兵机器人已被标记
	uint16_t Uav_special_vulnerable : 1;// bit4: 敌方空中机器人已被标记
	uint16_t Adv_sentry_vulnerable   : 1;  // bit5: 敌方哨兵机器人已被标记
	uint16_t hero_special_identification : 1;       // bit6: 己方1号英雄机器人被敌方标记
	uint16_t engineer_special_identification : 1;   // bit7: 己方2号工程机器人被敌方标记
	uint16_t infantry3_special_identification : 1;  // bit8: 己方3号步兵机器人被敌方标记
	uint16_t infantry4_special_identification : 1;  // bit9: 己方4号步兵机器人被敌方标记
	uint16_t Uav_special_identification : 1;        // bit10: 己方空中机器人被敌方标记
	uint16_t Own_sentry_special_identification : 1; // bit11: 己方哨兵机器人被敌方标记
	uint16_t reserved           : 4;  // bit12-15: 预留位
	// 注：
	/* Enemy robots: set to 1 when corresponding robot armor value >= 100; set to 0 when < 100
	   Ally robots: set to 1 when corresponding robot armor value >= 50; set to 0 when < 50 */
}ext_radar_mark_data_t;

/* ID: 0x020D Byte: 6 哨兵信息同步 */
typedef struct __attribute__((packed))
{
//	uint32_t sentry_info;
	uint32_t bullet_allowance       : 11;  // bit0-10: 剩余可兑换弹丸量
	uint32_t remote_bullet_count    : 4;   // bit11-14: 远程兑换弹丸成功次数
	uint32_t remote_health_count    : 4;   // bit15-18: 远程兑换血量成功次数
	uint32_t free_revive_available  : 1;   // bit19: 是否有免费复活机会
	uint32_t instant_revive_available : 1; // bit20: 是否可以立即复活
	uint32_t instant_revive_cost    : 10;  // bit21-30: 立即复活所需金币数
	uint32_t reserved_1             : 1;   // bit31: 预留位
	/*
	bit 0-10：远程兑换后，哨兵成功兑换弹丸后的剩余弹丸量。
	          初始为0；哨兵成功兑换弹丸后，该值更新为新的允许量。
	bit 11-14：哨兵成功远程兑换弹丸的次数。
	           初始为0；每次成功远程兑换弹丸后递增。
	bit 15-18：哨兵成功远程兑换血量的次数。
	           初始为0；每次成功远程兑换血量后递增。
	bit 19：哨兵当前是否有免费复活机会；
	        确认有时为1，否则为0。
	bit 20：哨兵当前是否可以兑换立即复活；
	        可以时为1，否则为0。
	bit 21-30：哨兵执行立即复活所需消耗的金币数。
	bit 31：预留位
	*/
//	uint16_t sentry_info_2;
	
	uint16_t in_combat_status       : 1;   // bit0: 是否在战斗状态
	uint16_t remaining_bullet       : 11;  // bit1-11: 17mm弹丸剩余可兑换量
	uint16_t at_present_posture     : 2;   /* bit 12-13: 哨兵当前姿态。
	                                          1 = 直立姿态；
	                                          2 = 蹲伏姿态；
	                                          3 = 移动姿态
	                                       */
	uint16_t Big_Fu_activate        : 1;   /* bit 14: 大型能量机关是否可激活；1 = 当前可激活 */
	uint16_t reserved_2             : 1;   // 预留位
//	uint16_t reserved_2             : 4;   // bit12-15: 预留位
//	/*
//	bit 0: 哨兵当前是否在战斗状态；1=战斗中，否则为0。
//	bit 1-11: 17mm弹丸剩余可兑换数量。
//	bit 12-15: 预留位。
//	*/
} ext_sentry_info_t;

/* ID: 0x020E Byte: 1 雷达站状态信息 */
typedef struct __attribute__((packed))
{
//	uint8_t radar_info;
	uint8_t double_vuln_chances   : 2;  // bit0-1: 双倍易伤触发机会次数（0-2）
	uint8_t is_double_vuln_active : 1;  // bit2: 敌方当前是否处于双倍易伤状态（0/1）
	uint8_t Own_encryption_level  : 2;  // bit3-4: 己方加密等级（敌方破解难度），最低为1，最高为3
	uint8_t revamp_secret_key     : 1;  // bit5: 当前是否需要修改密钥，1为需要修改
	uint8_t reserved              : 2;  // bit6-7: 预留位
	/*
	bit 0-1：雷达是否拥有双倍易伤触发机会；初始为0，值为雷达拥有的双倍易伤机会数，最大为2。
	bit 2：敌方当前是否处于双倍易伤状态。
	       0：敌方未处于双倍易伤状态。
	       1：敌方当前处于双倍易伤状态。
	bit 3-4：己方加密等级（敌方破解难度等级），最低为1，最高为3。
	bit 5：当前是否可以修改密钥，1为可以修改。
	bit 6-7：预留位。
	*/
	
} ext_radar_info_t;


/* ID: 0x0301 Byte: 127 机器人间交互数据 */
/* 
	
	交互数据：使用统一的数据段头部结构。
	字段包括数据命令ID、发送者ID、接收者ID以及数据段。
	交互数据包最大总长度为127字节。
	减去帧头、命令ID、帧尾以及数据段头部的6字节后，
	用户数据段最大为112字节。
	每1000ms内，英雄、工程、步兵和空中机器人可发送的数据总量上限为3720字节。
	雷达和哨兵机器人可发送的数据总量上限为5120字节。
	由于存在多个发送者ID，cmd_id频率上限为30Hz，采用优先级队列。
-
	机器人ID：
	1：英雄（己方）；
	2：工程（己方）；
	3/4/5：步兵（己方）；
	6：空中（己方）；
	7：哨兵（己方）；
	8：飞镖（己方）；
	9：雷达（己方）；
	10：前哨站（己方）；
	11：基地（己方）；
	101：英雄（敌方）；
	102：工程（敌方）；
	103/104/105：步兵（敌方）；
	106：空中（敌方）；
	107：哨兵（敌方）；
	108：飞镖（敌方）；
	109：雷达（敌方）；
	110：前哨站（敌方）；
	111：基地（敌方）；	
	客户端ID： 
	0x0101：己方英雄机器人选手端
	0x0102：己方工程机器人选手端
	0x0103/0x0104/0x0105：己方步兵机器人选手端，对应机器人ID 3~5
	0x0106：己方空中机器人选手端
	0x0165：敌方英雄机器人选手端
	0x0166：敌方工程机器人选手端
	0x0167/0x0168/0x0169：敌方步兵机器人选手端，对应机器人ID 3~5
	0x016A：敌方空中机器人选手端
	0x8080：服务器（用于哨兵/雷达指令）
*/

/* ID: 0x0301 Byte: 127 机器人间交互数据 */
typedef struct __attribute__((packed)){
    uint16_t data_cmd_id;              // 数据命令ID
    uint16_t sender_id;                // 发送者ID
    uint16_t receiver_id;              // 接收者ID
    /*
	Unicast communication:
	For all-robot multicast communication.
	If receiver is an operator PC, can send to multiple operator PCs corresponding to robots.
	ID mapping as above.
    */
    uint8_t user_data[user_data_size]; // 数据段
} ext_robot_interaction_data_t;

/* 交互数据子命令ID */
// 数据命令ID：0x0100
typedef struct __attribute__((packed)){
    uint8_t delete_type;  // 删除操作：0=空操作，1=删除图层，2=删除全部
    uint8_t layer;        // 图层编号：0~9
} ext_interaction_layer_delete_t;

// 数据命令ID：0x0101
typedef struct __attribute__((packed)){
    uint8_t figure_name[3];
    uint32_t operate_type : 3;   // 图形操作
    uint32_t figure_type : 3;    // 图形类型
    uint32_t layer : 4;          // 图层
    uint32_t color : 4;          // 颜色
    uint32_t details_a : 9;
    uint32_t details_b : 9;
    uint32_t width : 10;
    uint32_t start_x : 11;
    uint32_t start_y : 11;
    uint32_t details_c : 10;
    uint32_t details_d : 11;
    uint32_t details_e : 11;
} ext_interaction_figure_t;
/*
类型   details_a     details_b   details_c   details_d           details_e
直线   -             -           -           终点x坐标          终点y坐标
矩形   -             -           -           对角点x坐标        对角点y坐标
整圆   -             -           半径        -                   -
椭圆   -             -           -           x半轴长度          y半轴长度
圆弧   起始角度      终止角度    -           x半轴长度          y半轴长度
浮点数 字体大小      数值       数值 = 实际值 × 1000
整数   字体大小      -                       32位整数（int32_t）
字符   字体大小      字符串     -                   -
*/
// 数据命令ID：0x0102
typedef struct __attribute__((packed)){
    ext_interaction_figure_t interaction_figure[2];
} ext_interaction_figure_2_t;

// 数据命令ID：0x0103
typedef struct __attribute__((packed)){
    ext_interaction_figure_t interaction_figure[5];
} ext_interaction_figure_3_t;

// 数据命令ID：0x0104
typedef struct __attribute__((packed)){
    ext_interaction_figure_t interaction_figure[7];
} ext_interaction_figure_4_t;

// 数据命令ID：0x0110
typedef struct __attribute__((packed)){
    ext_interaction_figure_t graphic_data_struct;
    uint8_t data[30];
} ext_client_custom_character_t;

// 哨兵客户端指令：0x0120
typedef struct __attribute__((packed))
{ 
//	uint32_t sentry_cmd; 
	// 21位指令字段
	uint32_t confirm_revive           : 1;   // bit0: 是否确认复活
	uint32_t confirm_instant_revive   : 1;   // bit1: 是否确认立即复活兑换
	uint32_t bullet_allowance         : 11;  // bit2-12: 兑换弹丸值（累计值）
	uint32_t remote_bullet_request    : 4;   // bit13-16: 远程兑换弹丸请求次数（累计+1）
	uint32_t remote_health_request    : 4;   // bit17-20: 远程兑换血量请求次数（累计+1）
	// 11位预留位
	uint32_t at_present_posture       : 2;   /* bit 21-22: 哨兵姿态修改指令 */
	uint32_t Big_Fu_activate          : 1;   // bit 23: 哨兵确认大型能量机关激活
	uint32_t reserved                 : 8;  // bit24-31: 预留位
//	bit 0: Sentry client confirms revive.
//		0: Sentry does not confirm, revive will still execute if conditions met.
//		1: Sentry confirms revive; server will execute revive.
//	bit 1: Sentry client confirms instant revive exchange.
//		0: Sentry does not confirm instant revive exchange;
//		1: Sentry confirms instant revive exchange; if requirements met, gold deducted for exchange.
//	bit 2-12: Sentry bullet exchange value; initial value 0. Modify to request bullet exchange.
//	          Value changes require server confirmation to be valid.
//	bit 13-16: Sentry remote bullet exchange request; initial 0. Modify to request; increments by 1 each time.
//	           Value changes require server confirmation; invalid if not incrementing by 1.
//	bit 17-20: Sentry remote health exchange request; initial 0. Modify to request; increments by 1 each time.
//	           Value changes require server confirmation; invalid if not incrementing by 1.
//	哨兵发送多条指令时，服务器按bit位优先级处理；低位优先处理。
//	bit 21-22: Sentry posture modification command. 1 = standing posture.
//                                                 2 = kneeling posture.
//                                                 3 = moving posture.
//               Default 3. Modify to change sentry posture.
//    bit 23: Sentry confirms Big Fu buff activation.
//            1 = confirm. Default 0.
//    bit 24-31: Reserved.
//	*/
//    };
} ext_sentry_cmd_t;

// 雷达客户端指令：0x0121
typedef struct __attribute__((packed))
{ 
	uint8_t radar_cmd; 
	/*
	初始值为0。修改此值以触发双倍易伤。
	触发时雷达消耗一次双倍易伤机会，完成触发。
	值的变化需经服务器确认；每次递增1方为有效。

	当雷达触发双倍易伤时：
	双倍易伤立即生效。
	第二次双倍易伤仅在第一次结束后方能生效。
	*/
	uint8_t password_cmd; 
	uint8_t password_1; 
	uint8_t password_2; 
	uint8_t password_3; 
	uint8_t password_4; 
	uint8_t password_5; 
	uint8_t password_6;
	/*
	每个字节为ASCII字符（字母或数字）。初始值为空。
	byte1：指令类型；byte2-7：密钥值。
	当byte1=1时：修改此值可更新己方加密密钥。
	当byte1=2时：修改此值可尝试破解敌方密钥；服务器验证是否正确。
	注意：
	- 每次成功破解敌方密钥会使解密难度增加，加密等级上升。
	  密钥修改有限速；仅在限速间隔内生效。
	- 当byte1=2时，每次密钥验证尝试间隔限制为10秒；
	  10秒内再次尝试无效。
	*/
} ext_radar_cmd_t;

/* ID: 0x0302 Byte: 30 自定义控制器数据接口 */
typedef struct __attribute__((packed)){
    uint8_t data[30];  // 自定义数据
} ext_custom_robot_data_t;

/* ID: 0x0303 Byte: 15 客户端小地图交互数据 */
typedef struct __attribute__((packed)){
    float target_position_x;    // 目标位置x坐标，单位：m
    float target_position_y;    // 目标位置y坐标，单位：m
    uint8_t cmd_keyboard;       // 控制台按下的键盘按键（通用键值）
    uint8_t target_robot_id;    // 敌方机器人ID
    uint16_t cmd_source;        // 信息来源ID
} ext_map_command_t;

/* ID: 0x0304 Byte: 12 键鼠遥控数据 */
typedef struct __attribute__((packed))
{ 
	int16_t mouse_x; 	// 鼠标x轴移动速度，正值为向右移动
	int16_t mouse_y; 	// 鼠标y轴移动速度，正值为向下移动
	int16_t mouse_z; 	// 鼠标滚轮速度，正值为向下滚动
	int8_t left_button_down; 	// 鼠标左键是否按下：0=未按下，1=按下
	int8_t right_button_down; 	// 鼠标右键是否按下：0=未按下，1=按下
//	uint16_t keyboard_value; 	// 键盘按键信息，每个bit对应一个按键；0=未按下，1=按下
	uint16_t key_w    : 1;    // bit0: W键
	uint16_t key_s    : 1;    // bit1: S键
	uint16_t key_a    : 1;    // bit2: A键
	uint16_t key_d    : 1;    // bit3: D键
	uint16_t key_shift: 1;    // bit4: Shift键
	uint16_t key_ctrl : 1;    // bit5: Ctrl键
	uint16_t key_q    : 1;    // bit6: Q键
	uint16_t key_e    : 1;    // bit7: E键
	uint16_t key_r    : 1;    // bit8: R键
	uint16_t key_f    : 1;    // bit9: F键
	uint16_t key_g    : 1;    // bit10: G键
	uint16_t key_z    : 1;    // bit11: Z键
	uint16_t key_x    : 1;    // bit12: X键
	uint16_t key_c    : 1;    // bit13: C键
	uint16_t key_v    : 1;    // bit14: V键
	uint16_t key_b    : 1;    // bit15: B键
	uint16_t reserved; 	// 预留位
}ext_remote_control_t;

/* ID: 0x0305 Byte: 24 选手端小地图机器人数据 */
typedef struct __attribute__((packed)){
    uint16_t hero_position_x;       // 英雄机器人x位置坐标，单位：cm
    uint16_t hero_position_y;       // 英雄机器人y位置坐标，单位：cm
    uint16_t engineer_position_x;   // 工程机器人x位置坐标，单位：cm
    uint16_t engineer_position_y;   // 工程机器人y位置坐标，单位：cm
    uint16_t infantry_3_position_x; // 3号步兵机器人x位置坐标，单位：cm
    uint16_t infantry_3_position_y; // 3号步兵机器人y位置坐标，单位：cm
    uint16_t infantry_4_position_x; // 4号步兵机器人x位置坐标，单位：cm
    uint16_t infantry_4_position_y; // 4号步兵机器人y位置坐标，单位：cm
    uint16_t infantry_5_position_x; // 5号步兵机器人x位置坐标，单位：cm（预留位）
    uint16_t infantry_5_position_y; // 5号步兵机器人y位置坐标，单位：cm（预留位）
    uint16_t sentry_position_x;     // 哨兵机器人x位置坐标，单位：cm
    uint16_t sentry_position_y;     // 哨兵机器人y位置坐标，单位：cm
} ext_map_robot_data_t;

/* ID: 0x0306 Byte: 8 自定义控制器到选手端交互数据 */
typedef struct __attribute__((packed)){
    uint16_t key_value;         // 键盘键值
    uint16_t x_position : 12;   // 鼠标X轴位置
    uint16_t mouse_left : 4;    // 鼠标左键状态
    uint16_t y_position : 12;   // 鼠标Y轴位置
    uint16_t mouse_right : 4;   // 鼠标右键状态
    uint16_t reserved;          // 预留位
} ext_custom_client_data_t;

/* ID: 0x0307 Byte: 103 选手端小地图哨兵数据 */
typedef struct __attribute__((packed)){
    uint8_t intention;          // 意图：1=向目标点攻击，2=向目标点防守，3=向目标点移动
    uint16_t start_position_x;  // 路径起点x坐标，单位：dm
    uint16_t start_position_y;  // 路径起点y坐标，单位：dm
    int8_t delta_x[49];         // 路径x轴增量数组，单位：dm
    int8_t delta_y[49];         // 路径y轴增量数组，单位：dm
    uint16_t sender_id;         // 发送者ID
} ext_map_data_t;

/* ID: 0x0308 Byte: 34 选手端小地图自定义信息 */
typedef struct __attribute__((packed)){
    uint16_t sender_id;         // 发送者ID
    uint16_t receiver_id;       // 接收者ID
    uint8_t user_data[30];      // 字符串（UTF-16格式编码）
} ext_custom_info_t;

/* ID: 0x0309 Byte: 30 自定义控制器接收机器人数据 */
typedef struct __attribute__((packed)){
    uint8_t data[30];  // 自定义数据
} ext_robot_custom_data_t;

/* ID: 0x0310 Byte: 150 机器人发送给自定义客户端的数据 */
typedef struct __attribute__((packed)){
    uint8_t data[150];  // 自定义数据
} ext_robot_custom_data_2_t;
/* ID: 0x0311 Byte: 30 自定义客户端发送给机器人的自定义指令 */
typedef struct __attribute__((packed)){  
uint8_t data[30];  
} ext_robot_custom_data_3_t; 

/* ID: 0x0F01 Byte: 1(请求)/1(响应) 设置图传信道 */
typedef struct __attribute__((packed)){
    uint8_t channel;  // 发送：1-6信道号；接收：0=成功，1=进行中，2=无法设置
} ext_set_image_route_t;

/* ID: 0x0F02 Byte: 0(请求)/1(响应) 查询当前图传信道 */
typedef struct  __attribute__((packed)){
    uint8_t channel;  // 发送：无数据；接收：0=未设置，1-6当前信道号
} ext_query_image_route_t;

/* ========== 雷达独占通信链路数据结构 ========== */

/* ID: 0x0A01 Byte: 24 敌方机器人位置数据 */
typedef struct __attribute__((packed)){
    uint16_t enemy_hero_x;        // 敌方英雄机器人位置x坐标，单位：cm
    uint16_t enemy_hero_y;        // 敌方英雄机器人位置y坐标，单位：cm
    uint16_t enemy_engineer_x;    // 敌方工程机器人位置x坐标，单位：cm
    uint16_t enemy_engineer_y;    // 敌方工程机器人位置y坐标，单位：cm
    uint16_t enemy_infantry_3_x;  // 敌方3号步兵机器人位置x坐标，单位：cm
    uint16_t enemy_infantry_3_y;  // 敌方3号步兵机器人位置y坐标，单位：cm
    uint16_t enemy_infantry_4_x;  // 敌方4号步兵机器人位置x坐标，单位：cm
    uint16_t enemy_infantry_4_y;  // 敌方4号步兵机器人位置y坐标，单位：cm
    uint16_t enemy_air_x;         // 敌方空中机器人位置x坐标，单位：cm
    uint16_t enemy_air_y;         // 敌方空中机器人位置y坐标，单位：cm
    uint16_t enemy_sentry_x;      // 敌方哨兵机器人位置x坐标，单位：cm
    uint16_t enemy_sentry_y;      // 敌方哨兵机器人位置y坐标，单位：cm
} ext_radar_robot_position_t;

/* ID: 0x0A02 Byte: 12 敌方机器人血量信息 */
typedef struct __attribute__((packed)){
    uint16_t enemy_hero_HP;        // 敌方1号英雄机器人血量
    uint16_t enemy_engineer_HP;    // 敌方2号工程机器人血量
    uint16_t enemy_infantry_3_HP;  // 敌方3号步兵机器人血量
    uint16_t enemy_infantry_4_HP;  // 敌方4号步兵机器人血量
    uint16_t reserved;             // 预留位
    uint16_t enemy_sentry_HP;      // 敌方7号哨兵机器人血量
} ext_radar_robot_HP_t;

/* ID: 0x0A03 Byte: 10 敌方机器人剩余弹丸信息 */
typedef struct __attribute__((packed)){
    uint16_t enemy_hero_ammo;        // 敌方1号英雄机器人剩余弹丸量
    uint16_t enemy_infantry_3_ammo;  // 敌方3号步兵机器人剩余弹丸量
    uint16_t enemy_infantry_4_ammo;  // 敌方4号步兵机器人剩余弹丸量
    uint16_t enemy_air_ammo;         // 敌方6号空中机器人剩余弹丸量
    uint16_t enemy_sentry_ammo;      // 敌方7号哨兵机器人剩余弹丸量
} ext_radar_robot_ammo_t;

/* ID: 0x0A04 Byte: 8 敌方队伍状态信息 */
typedef struct __attribute__((packed)){
    uint16_t enemy_remaining_gold;   // 敌方剩余金币
    uint16_t enemy_total_gold;       // 敌方累计总金币
    // 敌方队伍状态bit位标志
    uint32_t Adv_supply_area_Occupation_status:1; // bit 0: 敌方补给区占领状态
    uint32_t Adv_cir_hland :2;                    // bit 1-2: 敌方圆形高地占领状态；1=敌方占领，2=己方占领
    uint32_t Adv_trapz_hland_pt :1;               // bit 3: 敌方梯形高地占领状态；1=已占领
    uint32_t Adv_fortress_pt:2;                   // bit 4-5: 敌方堡垒占领状态；0=未占领，1=敌方占领，2=己方占领，3=双方占领
    uint32_t Adv_outpost_pt:2;                    // bit 6-7: 敌方前哨站占领状态；0=未占领，1=敌方占领，2=己方占领
    uint32_t Adv_base_pt:1;                       // bit 8: 敌方基地占领状态；1=已占领
    uint32_t Adv_pre_ramp_jump_pt :1;             // bit 9: 敌方坡前飞跃点卡位状态；1=敌方占据
    uint32_t Adv_post_ramp_jump_pt:1;             // bit 10: 敌方坡后飞跃点卡位状态；1=敌方占据
    uint32_t Own_pre_ramp_jump_pt :1;             // bit 11: 己方坡前飞跃点被敌方卡位状态；1=被卡位
    uint32_t Own_post_ramp_jump_pt:1;             // bit 12: 己方坡后飞跃点被敌方卡位状态；1=被卡位
    uint32_t Adv_above_ctr_hland_pt:1;            // bit 13: 敌方中央高地上部卡位状态；1=敌方占据
    uint32_t Adv_above_ramp_jump_pt:1;            // bit 14: 敌方坡上飞跃点卡位状态；1=敌方占据
    uint32_t Adv_above_highway_pt:1;              // bit 15: 敌方公路上部卡位状态；1=敌方占据
    uint32_t reserved:15;// bit 17-31: 预留位
} ext_radar_team_status_t;


/* ID: 0x0A05 Byte: 36 敌方机器人当前Buff效果 */
typedef struct __attribute__((packed)){
    // 英雄机器人
    uint8_t enemy_hero_recovery_buff;
    uint16_t enemy_hero_cooling_buff;
    uint8_t enemy_hero_defence_buff;
    uint8_t enemy_hero_vulnerability_buff;
    uint16_t enemy_hero_attack_buff;
    // 工程机器人
    uint8_t enemy_engineer_recovery_buff;
    uint16_t enemy_engineer_cooling_buff;
    uint8_t enemy_engineer_defence_buff;
    uint8_t enemy_engineer_vulnerability_buff;
    uint16_t enemy_engineer_attack_buff;
    // 3号步兵机器人
    uint8_t enemy_infantry_3_recovery_buff;
    uint16_t enemy_infantry_3_cooling_buff;
    uint8_t enemy_infantry_3_defence_buff;
    uint8_t enemy_infantry_3_vulnerability_buff;
    uint16_t enemy_infantry_3_attack_buff;
    // 4号步兵机器人
    uint8_t enemy_infantry_4_recovery_buff;
    uint16_t enemy_infantry_4_cooling_buff;
    uint8_t enemy_infantry_4_defence_buff;
    uint8_t enemy_infantry_4_vulnerability_buff;
    uint16_t enemy_infantry_4_attack_buff;
    // 哨兵机器人
    uint8_t enemy_sentry_recovery_buff;
    uint16_t enemy_sentry_cooling_buff;
    uint8_t enemy_sentry_defence_buff;
    uint8_t enemy_sentry_vulnerability_buff;
    uint16_t enemy_sentry_attack_buff;
    uint8_t enemy_sentry_posture;  // 哨兵当前姿态
} ext_radar_robot_buff_t;

/* ID: 0x0A06 Byte: 6 敌方干扰解密密钥 */
typedef struct __attribute__((packed)){
    uint8_t key[6];  // 每个字节为ASCII字符（字母或数字），用于加密等级验证
} ext_radar_interference_key_t;

/* ========== 数据帧与联合体打包 ========== */

typedef struct __attribute__((packed)){
    uint8_t  Flag;       // 帧解析状态标志位
    uint16_t data_len;   // 数据长度
    uint16_t data_cnt;   // 已接收字节计数
    uint8_t  data;
} Judge_FLAG;

typedef struct  __attribute__((packed)){
    ext_robot_interaction_data_t interactive_data;
    float data1;
    float data2;
    float data3;
    u8    mask;
} client_show_data_t;

typedef struct __attribute__((packed)){
    xFrameHeader FrameHeader;
    CmdID CmdID;
    
    union __attribute__((packed)){
        ext_game_status_t           game_information;
        ext_robot_hurt_t            blood_changed_data;
        ext_shoot_data_t            real_shoot_data;
        ext_power_heat_data_t       real_powerheat_data;
        ext_event_data_t            rfid_data;
        ext_game_result_t           game_result_data;
        ext_buff_t                  get_buff_data;
        ext_game_robot_pos_t        gameRobotPos;
        client_show_data_t          client_show_data;
        // 雷达数据结构
        ext_radar_robot_position_t  radar_position;
        ext_radar_robot_HP_t        radar_HP;
        ext_radar_robot_ammo_t      radar_ammo;
        ext_radar_team_status_t     radar_team_status;
        ext_radar_robot_buff_t      radar_buff;
        ext_radar_interference_key_t radar_key;
        ext_set_image_route_t       image_route_set;
        ext_query_image_route_t     image_route_query;
    } Data;
    
    uint16_t CRC16;  // 整帧CRC16校验
} Dateframe_t;

/* 上传至客户端的数据结构 */
typedef struct __attribute__((packed)){
    xFrameHeader txFrameHeader;                 // 帧头
    uint16_t CmdID;                             // 命令ID
    ext_robot_interaction_data_t dataFrameHeader; // 数据段 header
    client_show_data_t clientData;              // 数据段
    uint16_t FrameTail;                         // 帧尾
} ext_SendClientData_t;

typedef struct __attribute__((packed)){
    uint8_t data[10];  // 数据段; n must be < 112
} robot_interactive_data_t;

/* 机器人通信数据包 */
typedef struct __attribute__((packed)){
    xFrameHeader txFrameHeader;                 // 帧头
    uint16_t CmdID;                             // 命令ID
    ext_robot_interaction_data_t dataFrameHeader; // 数据段 header
    robot_interactive_data_t interactData;      // 数据段
    uint16_t FrameTail;                         // 帧尾
} ext_CommunatianData_t;

/* 函数声明 */
void judgement_data_handler(uint8_t *p_frame);
void determine_ID(void);

#elif JUDGE_VERSION == JUDGE_25  // 旧版本（2025赛季协议）
// ... 旧版本代码保留以供参考 ...

#ifndef __JUDGEMENT_INFO_H__
#define __JUDGEMENT_INFO_H__

#include "stm32f4xx.h"                  // Device header
typedef uint8_t  u8;
#define		JUDGE_25		25			
#define		JUDGE_VERSION	JUDGE_25

#if JUDGE_VERSION==JUDGE_25

// 帧头 detail structure
#define    LEN_HEADER    5        // 帧头 length
#define    LEN_CMDID     2        // 命令ID length
#define    LEN_TAIL      2	      // 帧尾 CRC16

/* data send (forward) */
/* data receive */
#define BLUE  0
#define RED   1

// 0x0301 interaction data segment size
#define user_data_size 112	// Max size is 112

/* Custom frame header */
typedef __packed struct
{
	uint8_t  SOF;
	uint16_t DataLength;
	uint8_t  Seq;
	uint8_t  CRC8;
} xFrameHeader;

/********************************************* Command ID, data length, and communication path description ***************************************************************

	Command ID		DataLen		Description					Frequency				Sender/Receiver				Communication path

	0x00
	ID: 0x0001  Byte: 11    Game status data       				Fixed 1Hz      				Referee -> all robots			Wired
	ID: 0x0002  Byte:  1    Game result data         			End of game      			Referee -> all robots			Wired
	ID: 0x0003  Byte: 32	Robot HP data   				Fixed 3Hz				Referee -> all robots			Wired
  [Removed] ID: 0x0004  Byte:  3 	Dart status (dart-related)*
  [Removed] ID: 0x0005  Byte: 11 	ICRA AI Challenge buff/debuff zone status  	

	0x01
	ID: 0x0101  Byte:  4    Game event data   				Fixed 1Hz				Referee -> all robots			Wired
  [Removed] ID: 0x0102  Byte:  3    Supply station projectile identification    		
  [Removed] ID: 0X0103  Byte:  2    Supply station projectile reservation       	
	ID: 0X0104  Byte:  3    Referee warning data				Sent on warning/penalty;	Referee -> offending robot		Wired
															otherwise sent at 1Hz
	ID: 0x0105  Byte:  3    Dart remaining time				Fixed 1Hz				Referee -> all robots			Wired

	0x02
	ID: 0x0201  Byte: 13    Robot state and power management        	Fixed 10Hz				Referee -> all robots			Wired
	ID: 0x0202  Byte: 16    Real-time power/heat/shooter data   		Fixed 10Hz       			Robot module -> corresponding robot		Wired
	ID: 0x0203  Byte: 12    Robot position data           		Fixed 1Hz				Robot module -> corresponding robot		Wired
	ID: 0x0204  Byte:  7    Robot buff and debuff data         		Fixed 3Hz				Referee -> corresponding robot			Wired
  [Removed] ID: 0x0205  Byte:  3    Aerial robot energy status      		10Hz*
	ID: 0x0206  Byte:  1    Hurt status data           			On hurt event				Robot module -> corresponding robot			Wired
	ID: 0x0207  Byte:  7    Real-time shoot data           		On shoot event				Robot module -> corresponding robot			Wired
	ID: 0x0208  Byte:  8    Projectile allowance				Fixed 10Hz				Referee -> hero, engineer, sentry, aerial robots	Wired
	ID: 0x0209  Byte:  4    Robot RFID status				Fixed 3Hz				Referee -> robots with RFID modules		Wired
	ID: 0x020A	Byte:  6	Dart robot client command			Fixed 3Hz				Referee -> dart robots			Wired
	ID: 0x020B	Byte: 40	Ground robot position data			Fixed 1Hz				Referee -> sentry robots			Wired
	ID: 0x020C	Byte:  1	Radar mark progress data			Fixed 1Hz 				Referee -> radar station			Wired
	ID: 0x020D	Byte:  6	Sentry info sync				Fixed 1Hz				Referee -> sentry robots			Wired
	ID: 0x020E	Byte:  1	Radar station info sync				Fixed 1Hz				Referee -> radar station			Wired
	
	0x03
	ID: 0x0301  Byte:127    Robot interaction data			Sender determines; max 30Hz	-							Wired
	ID: 0x0302  Byte: 30    Custom robot data interface		Sent via client PC; max 30Hz	Custom controller -> client PC-connected robot		Client PC
	ID: 0x0303	Byte: 15	Client mini-map interaction data		Sent from operator PC			Operator PC -> referee -> specific robot		Wired
	ID: 0x0304	Byte: 12	Keyboard/mouse remote control			Fixed 30Hz				Operator PC -> client PC-connected robot			Client PC
	ID: 0x0305	Byte: 24	Operator PC mini-map robot data		Max 5Hz				Radar -> referee -> operator PC				Wired
	ID: 0x0306	Byte:  8	Custom controller to operator PC		Sender determines; max 30Hz	Custom controller -> operator PC			-
	ID: 0x0307	Byte:103	Operator PC mini-map sentry data		Max 1Hz				Sentry/auto-control robots -> operator PC		Wired
	ID: 0x0308	Byte: 34	Operator PC mini-map robot custom info	Max 3Hz				All robots -> operator PC				Wired
	ID: 0x0309	Byte: 30	Custom controller robot custom data	Max 10Hz				All robots -> custom controller via operator PC	Client PC
	

**********************************************************************************************************************************************/
// 命令ID枚举 - 用于判断接收到的数据类型
typedef enum
{ 
	ID_game_state       			= 0x0001,// 比赛状态数据
	ID_game_result 	   				= 0x0002,// 比赛结果数据
	ID_game_robot_HP       			= 0x0003,// 机器人血量数据
//	ID_game_dart_stauts				= 0x0004,// Dart status
//	ID_game_ICRA_buff_t				= 0x0005,// ICRA AI Challenge buff/debuff zone status
	
	ID_event_data  					= 0x0101,// 比赛事件数据 
//	ID_supply_projectile_action   	= 0x0102,// Supply station projectile identification
//	ID_supply_projectile_booking 	= 0x0103,// Supply station projectile reservation
	ID_referee_warning				= 0x0104,// 裁判警告信息
	ID_dart_remaining_time			= 0x0105,// 飞镖剩余时间
	
	ID_game_robot_state    			= 0x0201,// 机器人状态与电源管理数据
	ID_power_heat_data    			= 0x0202,// 实时功率/热量/射击数据
	ID_game_robot_pos        		= 0x0203,// 机器人位置数据
	ID_buff_musk					= 0x0204,// 机器人Buff/Debuff数据
//	ID_aerial_robot_energy			= 0x0205,// Aerial robot energy status
	ID_robot_hurt					= 0x0206,// 伤害状态数据
	ID_shoot_data					= 0x0207,// 实时射击数据
	ID_projectile_allowance			= 0x0208,// 弹丸剩余允许量
	ID_rfid_status					= 0x0209,// 机器人RFID状态
	ID_dart_client_cmd				= 0x020A,// 飞镖机器人客户端指令
	ID_ground_robot_position		= 0x020B,// 地面机器人位置数据
	ID_radar_mark_data				= 0x020C,// 雷达标记进度数据
	ID_sentry_info					= 0x020D,// 哨兵信息同步
	ID_radar_info					= 0x020E,// 雷达站信息同步
	
	ID_robot_interaction_data		= 0x0301,// 机器人间交互数据
	ID_custom_robot_data			= 0x0302,// 自定义控制器数据接口
	ID_map_command					= 0x0303,// 客户端小地图交互数据
	ID_remote_control				= 0x0304,// 键鼠遥控数据
	ID_map_robot_data				= 0x0305,// 选手端小地图机器人数据
	ID_custom_client_data			= 0x0306,// 自定义控制器到选手端交互数据
	ID_map_data						= 0x0307,// 选手端小地图哨兵数据
	ID_custom_info					= 0x0308,// 选手端小地图机器人自定义信息
	ID_robot_custom_data			= 0x0309,// 自定义控制器接收机器人数据
	// 2026赛季新增
	ID_robot_custom_client_data          = 0x0310,// 机器人发送给自定义客户端
	ID_client_custom_robot_data          = 0x0311,  // 自定义客户端发送自定义指令给机器人
	ID_set_transfer_image_route1         = 0x0F01,// 设置图传信道; frequency max 1Hz
      ID_set_transfer_image_route2         = 0x0F02 // 查询当前图传信道; frequency max 2Hz
	
	
} CmdID;

/* ID: 0x0001  Byte:  11    Game status data */
typedef __packed struct
{
	
	uint8_t game_type : 4;// bit 0-3: 比赛类型
	/*
	1: RoboMaster 机甲大师区域赛
	2: RoboMaster 机甲大师全国赛
	3: ICRA RoboMaster 高校人工智能挑战赛
	4: RoboMaster 机甲大师全国赛 3V3 对抗赛
	5: RoboMaster 机甲大师全国赛 全兵种对抗赛
	*/
	uint8_t game_progress : 4;// bit 4-7: 当前比赛阶段
	/*
	0: 未开始比赛
	1: 准备阶段
	2: 十秒倒计时自检阶段
	3: 进入倒计时
	4: 比赛中
	5: 比赛结算中
	*/
	uint16_t stage_remain_time;// 当前阶段剩余时间，单位：s
	uint64_t SyncTimeStamp;// 机器人接收到指令的精确Unix时间戳，仅在收到NTP同步时有效

} ext_game_status_t;

/* ID: 0x0002  Byte:  1    Game result data */
typedef __packed struct 
{ 
	uint8_t winner;
	/*
	0: 平局
	1: 红方胜利
	2: 蓝方胜利
	*/
} ext_game_result_t; 

/* ID: 0x0003  Byte:  32    Robot HP data */
typedef __packed struct
{
	uint16_t ally_1_robot_HP; // 己方1号英雄机器人血量; if robot not on field or eliminated, HP = 0 (same below)
	uint16_t ally_2_robot_HP; // 己方2号工程机器人血量
	uint16_t ally_3_robot_HP; // 己方3号步兵机器人血量
	uint16_t ally_4_robot_HP; // 己方4号步兵机器人血量
	uint16_t reserved;        // 预留位
	uint16_t ally_7_robot_HP; // 己方7号哨兵机器人血量
	uint16_t ally_outpost_HP; // 己方前哨站血量
	uint16_t ally_base_HP;    // 己方基地血量
} ext_game_robot_HP_t; 

///* ID: 0x0004  Byte:  3    Dart status */
//typedef __packed struct
//{
// uint8_t dart_belong; 
// uint16_t stage_remaining_time; 
//} ext_dart_status_t;
//// ICRA AI Challenge buff/debuff zone status (0x0005); frequency: 1Hz, sent to: all robots
//typedef __packed struct
//{
// uint8_t F1_zone_status:1;
// uint8_t F1_zone_buff_debuff_status:3; 
// uint8_t F2_zone_status:1;
// uint8_t F2_zone_buff_debuff_status:3; 
// uint8_t F3_zone_status:1;
// uint8_t F3_zone_buff_debuff_status:3; 
// uint8_t F4_zone_status:1;
// uint8_t F4_zone_buff_debuff_status:3; 
// uint8_t F5_zone_status:1;
// uint8_t F5_zone_buff_debuff_status:3; 
// uint8_t F6_zone_status:1;
// uint8_t F6_zone_buff_debuff_status:3;
// uint16_t red1_bullet_left;
// uint16_t red2_bullet_left;
//uint16_t blue1_bullet_left;
//uint16_t blue2_bullet_left;
//} ext_ICRA_buff_debuff_zone_status_t;


/* ID: 0x0101  Byte:  4    Game event data */
typedef __packed struct 
{ 
//	uint32_t event_type;
	/*
	0: Unoccupied / not activated
	1: Occupied / activated
	*/
	// First 8 bits: supply status
	uint32_t self_supply_non_overlap : 1;  // bit 0: 己方非重叠补给区被占领状态，1为已占领
	uint32_t self_supply_overlap     : 1;  // bit 1: 己方重叠补给区被占领状态，1为已占领
	uint32_t self_supply_rmul        : 1;  // bit 2: 己方RMUL补给区被占领状态，1为已占领（仅RMUL）
	uint32_t small_energy_active     : 2;  // bit 3-4: Small energy boost activation; 1=activated, 2=activating
	uint32_t large_energy_active     : 2;  // bit 5-6: Large energy boost activation; 1=activated, 2=activating
	uint32_t central_high_status     : 2;  // bit 7-8: 中央高地占领状态，1为己方占领，2为敌方占领
	uint32_t trapezoid_high_status   : 2;  // bit 9-10: 梯形高地占领状态，1为已占领

	// Middle section: time events
	uint32_t dart_hit_time           : 9;  // bit 11-19: 敌方飞镖最近一次命中前哨站/基地的时间（0-420），默认为0

	// Lower bits: target type and status
	uint32_t dart_hit_target_type    : 3;  /* bit 20-22: Target type of last enemy dart hit; default 0:
											 1 = ally outpost;
											 2 = aerial fixed target;
											 3 = aerial movable fixed target;
											 4 = aerial mobile target;
											 5 = aerial end-of-phase mobile target
										*/
	uint32_t center_point_status     : 2;  /* bit 23-24: Center point occupation status:
											 0 = unoccupied;
											 1 = ally occupied;
											 2 = enemy occupied;
											 3 = both occupied (RMUL only)
										*/
	uint32_t own_fort_buff_status	 : 2;  /* bit 25-26: Ally fortress buff occupation status:
											 0 = unoccupied;
											 1 = ally occupied;
											 2 = enemy occupied;
											 3 = both occupied
										*/
	uint32_t own_outpost_buff_status : 2; /* bit 27-28: Ally outpost buff occupation status:
	                                          0 = unoccupied;
											 1 = ally occupied;
											 2 = enemy occupied 
										*/
	uint32_t own_base_buff_status    : 1; /* bit 29: Ally base buff occupation status:
	                                          1 = occupied
										*/										
	uint32_t reserved                : 2;  // bit 30-31: (Reserved)
} ext_event_data_t; 

///* ID: 0x0102  Byte:  3    Supply station projectile identification */
//typedef __packed struct
//{
//	uint8_t reserved; 
//	uint8_t supply_robot_id; // Supply robot ID
//	uint8_t supply_projectile_step; // Supply port status
//	uint8_t supply_projectile_num;// Supply count
//} ext_supply_projectile_action_t;

///* ID: 0X0103  Byte:  2    Supply station projectile reservation (robot requests supply station data, sent by robot, max 10Hz) */
//typedef __packed struct 
//{ 
//	uint8_t supply_projectile_id;    
//	uint8_t supply_num;  
//} ext_supply_projectile_booking_t; 

/* ID: 0X0104  Byte: 3 		Referee warning info (cmd_id 0x0104), frequency: sent on penalty */		// 已更新至2023协议
typedef __packed struct
{
	uint8_t level;	// 最近一次收到的裁判判罚等级
	/*
	1: 双方黄牌
	2: 黄牌
	3: 红牌
	4: 取消比赛资格
	*/
	uint8_t offending_robot_id;	// 最近一次违规的机器人ID; ally robot 1 ID = 1, enemy robot 1 ID = 101
	uint8_t count;	// 对应判罚等级的违规次数 of last violation; default 0
}ext_referee_warning_t;

/* ID: 0x0105 Byte: 3 飞镖剩余时间 */
typedef __packed struct
{
	uint8_t dart_remaining_time;	// 当前飞镖阶段剩余时间，单位：秒
//	uint16_t dart_info; 	
	uint16_t last_hit_target     : 3;
	/*
	bit 0-2: 最近一次飞镖命中的目标，
	         默认为0；
	         1 = 己方前哨站；
	         2 = 空中固定目标；
	         3 = 空中可移动固定目标；
	         4 = 空中移动目标；
	         5 = 空中阶段末移动目标
	*/
	uint16_t opponent_hit_count  : 3; // bit 3-5: 敌方飞镖命中目标累计次数，默认0，最大4
	uint16_t selected_target     : 2;
	/*
	bit 6-7: Currently selected dart target,
	         默认/未选择/选择前哨站 = 0；
	         选择空中固定目标 = 1；
	         选择空中可移动固定目标 = 2；
	         选择空中移动目标 = 3；
	         选择空中阶段末移动目标 = 4
	*/
	uint16_t reserved           : 8; // bit 8-15: Reserved
} ext_dart_remaining_time_t;

/* ID: 0X0201  Byte: 13    Robot state and power management data */
typedef __packed struct
{
	uint8_t robot_id; 	// 机器人ID
	uint8_t robot_level; 	// 机器人等级
	uint16_t current_HP;  	// 机器人当前血量
	uint16_t maximum_HP;   	// 机器人血量上限
	uint16_t shooter_barrel_cooling_value;    // 1号发射机构枪管每秒冷却值
	uint16_t shooter_barrel_heat_limit;      	// 1号发射机构枪管热量上限
	uint16_t chassis_power_limit;      		// 机器人底盘功率上限
	
	// Power management module output status
	uint8_t power_management_gimbal_output : 1;	// bit 0: Gimbal power output; 0=off, 1=24V output
	uint8_t power_management_chassis_output : 1;  	// bit 1: Chassis power output; 0=off, 1=24V output
	uint8_t power_management_shooter_output : 1; 	// bit 2: Shooter power output; 0=off, 1=24V output
} ext_game_robot_status_t;

/* ID: 0X0202  Byte: 16    Real-time chassis power, buffer energy, and shooter heat data */
typedef __packed struct
{
	uint16_t reserved_chassis_voltage;	// 预留位 (chassis voltage)
	uint16_t reserved_chassis_current;	// 预留位 (chassis current)
	float reserved_chassis_power;     	// 预留位 (chassis power)
	uint16_t buffer_energy;         		// 缓冲能量，单位：J
	uint16_t shooter_17mm_1_barrel_heat; 	// 1号17mm发射机构枪管热量
//	uint16_t shooter_17mm_2_barrel_heat; 	// #2 17mm shooter barrel heat
	uint16_t shooter_42mm_barrel_heat;   	// 42mm发射机构枪管热量
} ext_power_heat_data_t;


/* ID: 0x0203  Byte: 12    Robot position data */
typedef __packed struct 
{   
	float x;   // 机器人位置x坐标，单位：m
	float y;   // 机器人位置y坐标，单位：m
//	float z;   
	float angle; // 机器人IMU模块朝向，单位：弧度，正东为0
} ext_game_robot_pos_t; 


/* ID: 0x0204  Byte:  1    Robot buff data */
typedef __packed struct
{
	uint8_t recovery_buff; 	// 机器人回血Buff（百分比），值为10表示每秒恢复血量上限的10%
	uint16_t cooling_buff;   // 枪管冷却Buff（直接值），值为x表示冷却速率增加x/s
	uint8_t defence_buff;  	// 机器人防御Buff（百分比），值为50表示50%防御增益
	uint8_t vulnerability_buff;	// 机器人易伤Debuff（百分比），值为30表示-30%防御减益
	uint16_t attack_buff;   // 机器人攻击Buff（百分比），值为50表示50%攻击增益
//	uint8_t remaining_energy; 	// 机器人剩余能量值
    // bit 0-6: 机器人剩余能量值，二进制编码表示剩余能量阈值
    // 当机器人能量小于50%时，机器人模块默认发送0x80；机器人初始能量为100%
	uint8_t energy_ge125 : 1;  // bit0: 剩余能量>=125%时为1，否则为0
	uint8_t energy_ge100 : 1;  // bit1: 剩余能量>=100%时为1，否则为0
	uint8_t energy_ge50 : 1;   // bit2: 剩余能量>=50%时为1，否则为0
	uint8_t energy_ge30 : 1;   // bit3: 剩余能量>=30%时为1，否则为0
	uint8_t energy_ge15 : 1;   // bit4: 剩余能量>=15%时为1，否则为0
	uint8_t energy_ge5  : 1;   // bit5: 剩余能量>=5%时为1，否则为0
	uint8_t energy_ge1 : 1;    // bit6: 剩余能量>=1%时为1，否则为0

}ext_buff_t;

///* ID: 0x0205  Byte:  2    Aerial robot energy status */
//typedef __packed struct
//{
// uint8_t airforce_status;  // Aerial robot status
// uint8_t time_remain;     // Status remaining time
//} aerial_robot_energy_t; 

/* ID: 0x0206 Byte: 1 伤害状态数据 */
typedef __packed struct 
{ 
	uint8_t armor_id : 4; 
	/*
	bit 0-3: 掉血原因 —— 装甲模块被弹丸攻击、碰撞或超射速导致；
	该4-bit值为装甲/碰撞模块的ID编号；
	其他原因掉血时，该值为0
	*/
	uint8_t hurt_type : 4; 
	/*
	bit 4-7: 血量变化类型；
	         0：装甲模块被弹丸攻击导致掉血；
	         1：装甲模块超射速导致掉血；
	         5：装甲模块碰撞导致掉血
	*/
} ext_robot_hurt_t; 

/* ID: 0x0207  Byte:  7    Real-time shoot data */
typedef __packed struct
{
	uint8_t bullet_type;	// Bullet type: 1=17mm, 2=42mm
	uint8_t shooter_id;		// Shooter ID: 1=#1 17mm shooter, 2=reserved, 3=42mm shooter
	uint8_t launching_frequency;   // 当前射频，单位：Hz
	float  initial_speed; 	// Initial bullet speed, m/s
} ext_shoot_data_t;

/* ID: 0x0208 Byte: 8 弹丸剩余允许量（发送频率：10Hz，所有机器人发送）*/			// 已更新至2023协议
typedef __packed struct
{
	uint16_t projectile_allowance_17mm;		// 17mm弹丸剩余允许发射量
	uint16_t projectile_allowance_42mm;		// 42mm弹丸剩余允许发射量
	uint16_t remaining_gold_coin;			// 剩余金币数量
	uint16_t fortress_buff_17mm_ammo_reserve;   // 堡垒Buff提供的额外17mm弹丸允许量（仅在实际占领堡垒时有效）
}ext_projectile_allowance_t;

/* ID: 0x0209	Robot RFID status */
typedef __packed struct
{
//	uint32_t rfid_status;	// bit位值为1/0：是否检测到对应的RFID标签
	uint32_t		Own_base_pt				: 1;	// bit 0: 己方基地增益点
	uint32_t		Own_cir_hland_pt		: 1;	// bit 1: 己方圆形高地增益点
	uint32_t		Adv_cir_hland_pt		: 1;	// bit 2: 敌方圆形高地增益点
	uint32_t		Own_trapz_hland_pt		: 1;	// bit 3: 己方梯形高地增益点
	uint32_t		Adv_trapz_hland_pt		: 1;	// bit 4: 敌方梯形高地增益点
	uint32_t		Own_pre_ramp_jump_pt	: 1;	// bit 5: 己方斜坡飞跃点（坡前）
	uint32_t		Own_post_ramp_jump_pt	: 1;	// bit 6: 己方斜坡飞跃点（坡后）
	uint32_t		Adv_pre_ramp_jump_pt	: 1;	// bit 7: 敌方斜坡飞跃点（坡前）
	uint32_t		Adv_post_ramp_jump_pt	: 1;	// bit 8: 敌方斜坡飞跃点（坡后）
	uint32_t		Own_under_ctr_hland_pt	: 1;	// bit 9: 己方中央高地下方
	uint32_t		Own_above_ctr_hland_pt	: 1;	// bit 10: 己方中央高地上方
	uint32_t		Adv_under_ctr_hland_pt	: 1;	// bit 11: 敌方中央高地下方
	uint32_t		Adv_above_ctr_hland_pt	: 1;	// bit 12: 敌方中央高地上方
	uint32_t		Own_under_highway_pt	: 1;	// bit 13: 己方公路下方
	uint32_t		Own_above_highway_pt	: 1;	// bit 14: 己方公路上方
	uint32_t		Adv_under_highway_pt	: 1;	// bit 15: 敌方公路下方
	uint32_t		Adv_above_highway_pt	: 1;	// bit 16: 敌方公路上方
	uint32_t		Own_fortress_pt			: 1;	// bit 17: 己方堡垒增益点
	uint32_t		Own_outpost_pt			: 1;	// bit 18: 己方前哨站增益点
	uint32_t		Own_sup_non_ovlp_ex_rmul: 1;	// bit 19: 己方非重叠补给区/RMUL补给区
	uint32_t		Own_sup_ovlp_ex			: 1;	// bit 20: 己方重叠补给区
	uint32_t		Own_assemble_pt	: 1;	// bit 21: 己方集合点
	uint32_t		Adv_assemble_pt	: 1;	// bit 22: 敌方集合点
	uint32_t		Central_boost_point_RMUL: 1;	// bit 23: 中央增益点（仅RMUL）
	uint32_t		Adv_fortress_pt			: 1;	// bit 24: 敌方堡垒增益点
	uint32_t          Adv_outpost_pt                : 1;  // bit 25: 敌方前哨站增益点
	uint32_t          Own_under_road_tunnel_pt   : 1;     // bit 26: 己方公路隧道下方（己方侧）
	uint32_t          Own_above_road_tunnel_pt   : 1;     // bit 27: Ally above road tunnel point (own side)
	uint32_t          Own_under_highway_tunnel_pt   : 1;  // bit 28: Ally under highway tunnel point (trapezoid low)
	uint32_t          Own_above_highway_tunnel_pt   : 1;  // bit 29: Ally above highway tunnel point (trapezoid high)
	uint32_t          Adv_under_road_tunnel_pt   : 1;     // bit 30: Enemy under road tunnel point (enemy side)
	uint32_t          Adv_above_road_tunnel_pt   : 1;     // bit 31: Enemy above road tunnel point (enemy side)
	// 注意：RFID点位仅在激活时有效；若检测到对应RFID但未启用，对应值为0
	uint8_t          Adv_above_highway_tunnel_pt ;  /* bit 0: Enemy under highway tunnel point (trapezoid low, enemy side)
	                                                   bit 1: Enemy above highway tunnel point (trapezoid high, enemy side)
									*/
} ext_rfid_status_t;

/* ID: 0x020A	Byte:  6	Dart robot client command */
typedef __packed struct
{
	uint8_t dart_launch_opening_status;	// Current dart launch station status
	/*
	1：关闭
	2：正在开启或关闭中
	0：已开启
	*/
	uint8_t reserved_dart_attack_target;	// 预留位
	uint16_t target_change_time;		// 飞镖剩余时间 when target was changed, unit: seconds; default 0 when no target change
	uint16_t operate_launch_cmd_time;	// 飞镖剩余时间 when last valid launch command was confirmed, unit: seconds; initial value 0
} ext_dart_client_cmd_t;

/* ID: 0x020B	All ally robot positions, unit: meters */
typedef __packed struct
{
	float hero_x;			// Ally hero robot position X coordinate
	float hero_y;			// Ally hero robot position Y coordinate
	float engineer_x;		// Ally engineer robot position X coordinate
	float engineer_y;		// Ally engineer robot position Y coordinate
	float standard_3_x;	// Ally infantry #3 position X coordinate
	float standard_3_y;	// Ally infantry #3 position Y coordinate
	float standard_4_x;	// Ally infantry #4 position X coordinate
	float standard_4_y;	// Ally infantry #4 position Y coordinate
	float reserved_standard_5_x;	// 预留位 (ally infantry #5 position X)
	float reserved_standard_5_y;	// 预留位 (ally infantry #5 position Y)
}ext_ground_robot_position_t;

/* 
	ID: 0x020C	Enemy robot armor vulnerable mark	
	For enemy robots: set to 1 when corresponding robot armor value >= 100; set to 0 when < 100
*/
typedef __packed struct
{
//	uint8_t mark_progress;
	uint16_t hero_vulnerable     : 1;  // bit0: 敌方1号英雄机器人已被标记
	uint16_t engineer_vulnerable : 1;  // bit1: 敌方2号工程机器人已被标记
	uint16_t infantry3_vulnerable: 1;  // bit2: 敌方3号步兵机器人已被标记
	uint16_t infantry4_vulnerable: 1;  // bit3: 敌方4号步兵机器人已被标记
	uint16_t Adv_sentry_vulnerable   : 1;  // bit4: Enemy sentry robot vulnerable
	uint16_t hero_special_identification : 1;       // bit 5: Ally #1 hero robot mark
	uint16_t engineer_special_identification : 1;   // bit 6: Ally #2 engineer robot mark
	uint16_t infantry3_special_identification : 1;  // bit 7: Ally #3 infantry robot mark
	uint16_t infantry4_special_identification : 1;  // bit 8: Ally #4 infantry robot mark
	uint16_t Own_sentry_special_identification : 1; // bit 9: Ally sentry robot mark
	uint16_t reserved           : 6;  // bit10-15: Reserved
	// 注：
	/* Enemy robots: set to 1 when corresponding robot armor value >= 100; set to 0 when < 100
	   Ally robots: set to 1 when corresponding robot armor value >= 50; set to 0 when < 50 */
}ext_radar_mark_data_t;

/* ID: 0x020D Byte: 6 哨兵信息同步 */
typedef __packed struct
{
//	uint32_t sentry_info;
	uint32_t bullet_allowance       : 11;  // bit0-10: 剩余可兑换弹丸量
	uint32_t remote_bullet_count    : 4;   // bit11-14: 远程兑换弹丸成功次数
	uint32_t remote_health_count    : 4;   // bit15-18: 远程兑换血量成功次数
	uint32_t free_revive_available  : 1;   // bit19: 是否有免费复活机会
	uint32_t instant_revive_available : 1; // bit20: 是否可以立即复活
	uint32_t instant_revive_cost    : 10;  // bit21-30: 立即复活所需金币数
	uint32_t reserved_1             : 1;   // bit31: 预留位
	/*
	bit 0-10：远程兑换后，哨兵成功兑换弹丸后的剩余弹丸量。
	          初始为0；哨兵成功兑换弹丸后，该值更新为新的允许量。
	bit 11-14：哨兵成功远程兑换弹丸的次数。
	           初始为0；每次成功远程兑换弹丸后递增。
	bit 15-18：哨兵成功远程兑换血量的次数。
	           初始为0；每次成功远程兑换血量后递增。
	bit 19：哨兵当前是否有免费复活机会；
	        确认有时为1，否则为0。
	bit 20：哨兵当前是否可以兑换立即复活；
	        可以时为1，否则为0。
	bit 21-30：哨兵执行立即复活所需消耗的金币数。
	bit 31：预留位
	*/
//	uint16_t sentry_info_2;
	uint16_t at_present_posture     : 2;   /* bit 12-13: 哨兵当前姿态。
	                                          1 = 直立姿态；
	                                          2 = 蹲伏姿态；
	                                          3 = 移动姿态
	                                       */
	uint16_t Big_Fu_activate        : 1;   /* bit 14: 大型能量机关是否可激活；1 = 当前可激活 */
	uint16_t reserved_2             : 1;   // 预留位
//	uint16_t in_combat_status       : 1;   // bit0: 是否在战斗状态
//	uint16_t remaining_bullet       : 11;  // bit1-11: 17mm弹丸剩余可兑换量
//	uint16_t reserved_2             : 4;   // bit12-15: 预留位
//	/*
//	bit 0: 哨兵当前是否在战斗状态；1=战斗中，否则为0。
//	bit 1-11: 17mm弹丸剩余可兑换数量。
//	bit 12-15: 预留位。
//	*/
} ext_sentry_info_t;


/* ID: 0x020E Byte: 1 雷达站状态信息 */
typedef __packed struct
{
//	uint8_t radar_info;
	uint8_t double_vuln_chances   : 2;  // bit0-1: 双倍易伤触发机会次数（0-2）
	uint8_t is_double_vuln_active : 1;  // bit2: 敌方当前是否处于双倍易伤状态（0/1）
	uint8_t Own_encryption_level  : 2;  // bit3-4: 己方加密等级（敌方破解难度），最低为1，最高为3
	uint8_t revamp_secret_key     : 1;  // bit5: 当前是否需要修改密钥，1为需要修改
	uint8_t reserved              : 2;  // bit6-7: 预留位
	/*
	bit 0-1: Whether radar has double vulnerability chances; initial value 0, value = radar's double vulnerability chances, max 2.
	bit 2：敌方当前是否处于双倍易伤状态。
	       0：敌方未处于双倍易伤状态。
	       1：敌方当前处于双倍易伤状态。
	bit 3-4：己方加密等级（敌方破解难度等级），最低为1，最高为3。
	bit 5：当前是否可以修改密钥，1为可以修改。
	bit 6-7：预留位。
	*/
	
} ext_radar_info_t;


/* ID: 0x0301 Byte: 127 机器人间交互数据 */
/* 
	
	交互数据：使用统一的数据段头部结构。
	字段包括数据命令ID、发送者ID、接收者ID以及数据段。
	交互数据包最大总长度为127字节。
	减去帧头、命令ID、帧尾以及数据段头部的6字节后，
	用户数据段最大为112字节。
	每1000ms内，英雄、工程、步兵和空中机器人可发送的数据总量上限为3720字节。
	雷达和哨兵机器人可发送的数据总量上限为5120字节。
	由于存在多个发送者ID，cmd_id频率上限为30Hz，采用优先级队列。
-
	机器人ID：
	1：英雄（己方）；
	2：工程（己方）；
	3/4/5：步兵（己方）；
	6：空中（己方）；
	7：哨兵（己方）；
	8：飞镖（己方）；
	9：雷达（己方）；
	10：前哨站（己方）；
	11：基地（己方）；
	101：英雄（敌方）；
	102：工程（敌方）；
	103/104/105：步兵（敌方）；
	106：空中（敌方）；
	107：哨兵（敌方）；
	108：飞镖（敌方）；
	109：雷达（敌方）；
	110：前哨站（敌方）；
	111：基地（敌方）；	
	客户端ID： 
	0x0101：己方英雄机器人选手端
	0x0102：己方工程机器人选手端
	0x0103/0x0104/0x0105：己方步兵机器人选手端，对应机器人ID 3~5
	0x0106：己方空中机器人选手端
	0x0165：敌方英雄机器人选手端
	0x0166：敌方工程机器人选手端
	0x0167/0x0168/0x0169：敌方步兵机器人选手端，对应机器人ID 3~5
	0x016A：敌方空中机器人选手端
	0x8080：服务器（用于哨兵/雷达指令）
*/
typedef __packed struct
{
	uint16_t data_cmd_id;	// 数据命令ID (sub-command ID for interaction data)
	uint16_t sender_id;		// 发送者ID (matches robot ID; see mapping above)
	uint16_t receiver_id;	// 接收者ID
	/*
	Unicast communication:
	For all-robot multicast communication.
	If receiver is an operator PC, can send to multiple operator PCs corresponding to robots.
	ID mapping as above.
	*/
	uint8_t user_data[user_data_size];	// 数据段; user_data_size max is 112 (defined above for easy resizing)
}ext_robot_interaction_data_t; 

/* Upload data structure */
typedef struct 
{
	uint8_t	 Flag;			// 帧解析状态标志位
	uint16_t data_len;		// 数据长度
	uint16_t data_cnt;		// 已接收字节计数
	uint8_t	 data;
}Judge_FLAG;

typedef __packed struct
{
	ext_robot_interaction_data_t interactive_data;
	float data1;
	float data2;
	float data3;
	u8    mask;
} client_show_data_t;

typedef __packed struct
{
	xFrameHeader		FrameHeader;
	CmdID			    CmdID;

  __packed union
	{ 
		ext_game_status_t 			game_information;
		ext_robot_hurt_t  			blood_changed_data;
		ext_shoot_data_t       		real_shoot_data;
		ext_power_heat_data_t   	real_powerheat_data;
		ext_event_data_t      		rfid_data;
		ext_game_result_t      		game_result_data;
		ext_buff_t         			get_buff_data;
		ext_game_robot_pos_t		gameRobotPos;
		client_show_data_t  		client_show_data;
	}Data;
	uint16_t		CRC16;	// 整帧CRC16校验
}Dateframe_t;// Data frame

/* Interaction data sub-commands:
	Data Cmd ID    Data segment length    Description
	0x0200~0x02FF  x <= 112              Robot-to-robot communication
	0x0100          2                     Operator PC delete layer
	0x0101          15                    Operator PC draw one figure
	0x0102          30                    Operator PC draw two figures
	0x0103          75                    Operator PC draw five figures
	0x0104          105                   Operator PC draw seven figures
	0x0110          45                    Operator PC draw character figure
	0x0120          4                     Sentry client command
	0x0121          1                     Radar client command
	注意： 0x100~0x110 used in RM_Client_UI.c/.h
*/

// 数据命令ID：0x0100
typedef __packed struct
{
	uint8_t delete_type;	// 删除操作：0=空操作，1=删除图层，2=删除全部
	uint8_t layer;			// 图层编号：0~9
}ext_interaction_layer_delete_t; 

// 数据命令ID：0x0101
typedef __packed struct
{
	uint8_t figure_name[3];	
	uint32_t operate_tpye:3;
	uint32_t figure_tpye:3;	
	uint32_t layer:4;		
	uint32_t color:4;		
	uint32_t details_a:9;
	uint32_t details_b:9;
	uint32_t width:10;
	uint32_t start_x:11;
	uint32_t start_y:11;
	uint32_t details_c:10;
	uint32_t details_d:11;
	uint32_t details_e:11;
}ext_interaction_figure_t; 
/*
Type    details_a     details_b   details_c   details_d           details_e
Line    -             -           -           end x-coordinate    end y-coordinate
Rect    -             -           -           opposite x-coord    opposite y-coord
Circle  -             -           radius      -                   -
Ellipse -             -           -           x semi-axis length  y semi-axis length
Arc     start_angle   end_angle   -           x semi-axis length  y semi-axis length
Float   font_size     value       value = actual value * 1000
Int     font_size     -                       32-bit integer (int32_t)
Char    font_size     char_string -           -                   -
*/
// 数据命令ID：0x0102
typedef __packed struct
{
	ext_interaction_figure_t interaction_figure[2];
}ext_interaction_figure_2_t; 

// 数据命令ID：0x0103
typedef __packed struct 
{ 
	ext_interaction_figure_t interaction_figure[5]; 
}ext_interaction_figure_3_t;

// 数据命令ID：0x0104
typedef __packed struct 
{ 
	ext_interaction_figure_t interaction_figure[7]; 
}ext_interaction_figure_4_t;

// 数据命令ID：0x0110
typedef __packed struct 
{ 
	ext_interaction_figure_t interaction_figure;
	uint8_t data[30]; 
} ext_client_custom_character_t;

// 哨兵客户端指令：0x0120
typedef __packed struct 
{ 
//	uint32_t sentry_cmd; 
	// 21位指令字段
	uint32_t confirm_revive           : 1;   // bit0: 是否确认复活
	uint32_t confirm_instant_revive   : 1;   // bit1: 是否确认立即复活兑换
	uint32_t bullet_allowance         : 11;  // bit2-12: 兑换弹丸值（累计值）
	uint32_t remote_bullet_request    : 4;   // bit13-16: 远程兑换弹丸请求次数（累计+1）
	uint32_t remote_health_request    : 4;   // bit17-20: 远程兑换血量请求次数（累计+1）
	// 11位预留位
	uint32_t at_present_posture       : 2;   /* bit 21-22: 哨兵姿态修改指令 */
	uint32_t Big_Fu_activate          : 1;   // bit 23: 哨兵确认大型能量机关激活
	uint32_t reserved                 : 8;  // bit24-31: 预留位
//	bit 0: Sentry client confirms revive.
//		0: Sentry does not confirm, revive will still execute if conditions met.
//		1: Sentry confirms revive; server will execute revive.
//	bit 1: Sentry client confirms instant revive exchange.
//		0: Sentry does not confirm instant revive exchange;
//		1: Sentry confirms instant revive exchange; if requirements met, gold deducted for exchange.
//	bit 2-12: Sentry bullet exchange value; initial value 0. Modify to request bullet exchange.
//	          Value changes require server confirmation to be valid.
//	bit 13-16: Sentry remote bullet exchange request; initial 0. Modify to request; increments by 1 each time.
//	           Value changes require server confirmation; invalid if not incrementing by 1.
//	bit 17-20: Sentry remote health exchange request; initial 0. Modify to request; increments by 1 each time.
//	           Value changes require server confirmation; invalid if not incrementing by 1.
//	哨兵发送多条指令时，服务器按bit位优先级处理；低位优先处理。
//	bit 21-22: Sentry posture modification command. 1 = standing posture.
//                                                 2 = kneeling posture.
//                                                 3 = moving posture.
//               Default 3. Modify to change sentry posture.
//    bit 23: Sentry confirms Big Fu buff activation.
//            1 = confirm. Default 0.
//    bit 24-31: Reserved.
//	*/
//    };
} ext_sentry_cmd_t;


// 雷达客户端指令：0x0121
typedef __packed struct
{ 
	uint8_t radar_cmd; 
	/*
	初始值为0。修改此值以触发双倍易伤。
	触发时雷达消耗一次双倍易伤机会，完成触发。
	值的变化需经服务器确认；每次递增1方为有效。

	当雷达触发双倍易伤时：
	双倍易伤立即生效。
	第二次双倍易伤仅在第一次结束后方能生效。
	*/
	uint8_t password_cmd; 
	uint8_t password_1; 
	uint8_t password_2; 
	uint8_t password_3; 
	uint8_t password_4; 
	uint8_t password_5; 
	uint8_t password_6;
	/*
	每个字节为ASCII字符（字母或数字）。初始值为空。
	byte1：指令类型；byte2-7：密钥值。
	当byte1=1时：修改此值可更新己方加密密钥。
	当byte1=2时：修改此值可尝试破解敌方密钥；服务器验证是否正确。
	注意：
	- 每次成功破解敌方密钥会使解密难度增加，加密等级上升。
	  密钥修改有限速；仅在限速间隔内生效。
	- 当byte1=2时，每次密钥验证尝试间隔限制为10秒；
	  10秒内再次尝试无效。
	*/
} ext_radar_cmd_t;



// 帧头  Cmd ID   Data segment header   Data segment   Frame tail
// Upload to client
typedef __packed struct
{
	xFrameHeader   							txFrameHeader;// 帧头
	uint16_t		 						CmdID;// 命令ID
	ext_robot_interaction_data_t   			dataFrameHeader;// 数据段 header
	client_show_data_t  					clientData;// 数据段
	uint16_t		 						FrameTail;// 帧尾
}ext_SendClientData_t;


typedef __packed struct // Unmodified, legacy
{ 
	uint8_t data[10]; // 数据段, n must be < 112
} robot_interactive_data_t;

// Robot interaction message
typedef __packed struct
{
	xFrameHeader   							txFrameHeader;// 帧头
	uint16_t								CmdID;// 命令ID
	ext_robot_interaction_data_t   			dataFrameHeader;// 数据段 header
	robot_interactive_data_t  	 			interactData;// 数据段
	uint16_t		 						FrameTail;// 帧尾
}ext_CommunatianData_t;

/* 0x0302	Byte: 30    Custom robot data interface
Robot can communicate via client PC path with corresponding operator PC-connected custom controller.
*/
typedef __packed struct 
{ 
	uint8_t data[30]; 	// 自定义数据
}ext_custom_robot_data_t;

/* 0x0303	Byte: 15	Client mini-map interaction data */
typedef __packed struct 
{ 
	float target_position_x;	// 目标位置x坐标，单位：m; 0 when only target robot ID is set
	float target_position_y; 	// 目标位置y坐标，单位：m; 0 when only target robot ID is set
	uint8_t cmd_keyboard; 		// 控制台按下的键盘按键（通用键值）; 0 when no key pressed
	uint8_t target_robot_id; 	// Enemy robot; ID mapping as above; 0 when no target
	uint16_t cmd_source; 		// 信息来源ID; ID mapping as above
}ext_map_command_t;

/* ID: 0x0304 Byte: 12 键鼠遥控数据 */
typedef __packed struct 
{ 
	int16_t mouse_x; 	// 鼠标x轴移动速度，正值为向右移动
	int16_t mouse_y; 	// 鼠标y轴移动速度，正值为向下移动
	int16_t mouse_z; 	// 鼠标滚轮速度，正值为向下滚动
	int8_t left_button_down; 	// 鼠标左键是否按下：0=未按下，1=按下
	int8_t right_button_down; 	// 鼠标右键是否按下：0=未按下，1=按下
//	uint16_t keyboard_value; 	// 键盘按键信息，每个bit对应一个按键；0=未按下，1=按下
	uint16_t key_w    : 1;    // bit0: W键
	uint16_t key_s    : 1;    // bit1: S键
	uint16_t key_a    : 1;    // bit2: A键
	uint16_t key_d    : 1;    // bit3: D键
	uint16_t key_shift: 1;    // bit4: Shift键
	uint16_t key_ctrl : 1;    // bit5: Ctrl键
	uint16_t key_q    : 1;    // bit6: Q键
	uint16_t key_e    : 1;    // bit7: E键
	uint16_t key_r    : 1;    // bit8: R键
	uint16_t key_f    : 1;    // bit9: F键
	uint16_t key_g    : 1;    // bit10: G键
	uint16_t key_z    : 1;    // bit11: Z键
	uint16_t key_x    : 1;    // bit12: X键
	uint16_t key_c    : 1;    // bit13: C键
	uint16_t key_v    : 1;    // bit14: V键
	uint16_t key_b    : 1;    // bit15: B键
	uint16_t reserved; 	// 预留位
}ext_remote_control_t;

/* 0x0305	Byte: 24	Operator PC mini-map robot data
Operator PC mini-map can receive and display robot data.
Radar can send enemy robot position data via this path to operator PC; positions shown on mini-map.
*/
typedef __packed struct 
{ 
	uint16_t hero_position_x; // 英雄机器人x位置坐标，单位：cm
	uint16_t hero_position_y; // 英雄机器人y位置坐标，单位：cm
	uint16_t engineer_position_x; // 工程机器人x位置坐标，单位：cm
	uint16_t engineer_position_y; // 工程机器人y位置坐标，单位：cm
	uint16_t infantry_3_position_x; // 3号步兵机器人x位置坐标，单位：cm
	uint16_t infantry_3_position_y; // 3号步兵机器人y位置坐标，单位：cm
	uint16_t infantry_4_position_x; // 4号步兵机器人x位置坐标，单位：cm
	uint16_t infantry_4_position_y; // 4号步兵机器人y位置坐标，单位：cm
	uint16_t infantry_5_position_x; // Infantry #5 x position, unit: cm
	uint16_t infantry_5_position_y; // Infantry #5 y position, unit: cm
	uint16_t sentry_position_x; // 哨兵机器人x位置坐标，单位：cm
	uint16_t sentry_position_y; // 哨兵机器人y位置坐标，单位：cm
}ext_map_robot_data_t;

/* 0x0306	Byte:  8	Custom controller to operator PC data
Custom controller can use custom controller module to simulate operator PC.
*/
typedef __packed struct 
{ 
	uint16_t key_value; 	// 键盘键值; bit 0-7: key #1 value, bit 8-15: key #2 value
	uint16_t x_position:12; // 鼠标X轴位置
	uint16_t mouse_left:4; 	// 鼠标左键状态
	uint16_t y_position:12;	// 鼠标Y轴位置
	uint16_t mouse_right:4; // 鼠标右键状态
	uint16_t reserved; 		// 预留位
}ext_custom_client_data_t;

/* 0x0307	Byte:103	Operator PC mini-map sentry data
Sentry or robots using auto-control mode can send path data via this path to operator PC;
path is displayed on mini-map.
*/
typedef __packed struct 
{ 
	uint8_t intention; // 1: Attack target point, 2: Defend target point, 3: Move to target point
	uint16_t start_position_x;	// 路径起点x坐标，单位：dm
	uint16_t start_position_y;	// 路径起点y坐标，单位：dm
	int8_t delta_x[49]; 	// 路径x轴增量数组，单位：dm
	int8_t delta_y[49]; 	// 路径y轴增量数组，单位：dm
	uint16_t sender_id;		// 发送者ID
}ext_map_data_t;

/* 0x0308	Byte: 34	Operator PC mini-map robot custom info
All robots can send custom info via this path to operator PC; info displayed at specific position on mini-map.
*/
typedef __packed struct 
{ 
	uint16_t sender_id; 	// 发送者ID
	uint16_t receiver_id; 	// 接收者ID
	uint8_t user_data[30]; 	// String (utf-16 encoded; supports Chinese display; pay attention to data size when sending)
}ext_custom_info_t;

/* 0x0309	Byte: 30    Custom controller robot custom data */
typedef __packed struct 
{ 
	uint8_t data[30]; 
}ext_robot_custom_data_t;

/* 0x0310   byte: 150   Robot sends data to custom client */
typedef __packed struct 
{ 
      uint8_t data[150]; 
}ext_robot_custom_data_2_t;



#endif


void  judgement_data_handler(uint8_t *p_frame);
void determine_ID(void);
#endif
#endif  // JUDGE_VERSION

#endif  // __JUDGEMENT_INFO_H__
