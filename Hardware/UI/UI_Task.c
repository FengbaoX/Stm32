#include "UI/UI_Task.h"
#include "ui_g.h"
#include "Bsp_DBUS/uart_bsp.h"
#include "Mycan/Mycan.h"
#include "cmsis_os2.h"
#include "judgement_info/judgement_info.h"
extern ext_game_robot_status_t  GameRobotStat; 
void ui_send_task(void *argument){
    ui_init_g();
    while(1){
        ui_self_id = GameRobotStat.robot_id;
        if(IF_KEY_PRESSED_E){
            ui_init_g();
        }
        ui_g_Ungroup_NewNumber1->number = Chassis_M3508[0].given_current;
        ui_g_Ungroup_NewNumber2->number = Chassis_M3508[0].ecd;
        ui_g_Ungroup_NewNumber3->number = Chassis_M3508[1].given_current;
        ui_g_Ungroup_NewNumber4->number = Chassis_M3508[1].ecd;
        ui_g_Ungroup_NewNumber5->number = Chassis_M3508[2].given_current;
        ui_g_Ungroup_NewNumber6->number = Chassis_M3508[2].ecd;
        ui_g_Ungroup_NewNumber7->number = Chassis_M3508[3].given_current;
        ui_g_Ungroup_NewNumber8->number = Chassis_M3508[3].ecd;

        ui_update_g();
        osDelay(1);
    }
}
