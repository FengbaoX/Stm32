//
// Created by RM UI Designer
// Dynamic Edition
//

#ifndef UI_g_H
#define UI_g_H

#include "ui_interface.h"

extern ui_interface_figure_t ui_g_now_figures[8];
extern uint8_t ui_g_dirty_figure[8];

extern uint8_t ui_g_max_send_count[8];

#define ui_g_Ungroup_NewNumber1 ((ui_interface_number_t*)&(ui_g_now_figures[0]))
#define ui_g_Ungroup_NewNumber2 ((ui_interface_number_t*)&(ui_g_now_figures[1]))
#define ui_g_Ungroup_NewNumber3 ((ui_interface_number_t*)&(ui_g_now_figures[2]))
#define ui_g_Ungroup_NewNumber4 ((ui_interface_number_t*)&(ui_g_now_figures[3]))
#define ui_g_Ungroup_NewNumber5 ((ui_interface_number_t*)&(ui_g_now_figures[4]))
#define ui_g_Ungroup_NewNumber6 ((ui_interface_number_t*)&(ui_g_now_figures[5]))
#define ui_g_Ungroup_NewNumber7 ((ui_interface_number_t*)&(ui_g_now_figures[6]))
#define ui_g_Ungroup_NewNumber8 ((ui_interface_number_t*)&(ui_g_now_figures[7]))


#define ui_g_Ungroup_NewNumber1_max_send_count (ui_g_max_send_count[0])
#define ui_g_Ungroup_NewNumber2_max_send_count (ui_g_max_send_count[1])
#define ui_g_Ungroup_NewNumber3_max_send_count (ui_g_max_send_count[2])
#define ui_g_Ungroup_NewNumber4_max_send_count (ui_g_max_send_count[3])
#define ui_g_Ungroup_NewNumber5_max_send_count (ui_g_max_send_count[4])
#define ui_g_Ungroup_NewNumber6_max_send_count (ui_g_max_send_count[5])
#define ui_g_Ungroup_NewNumber7_max_send_count (ui_g_max_send_count[6])
#define ui_g_Ungroup_NewNumber8_max_send_count (ui_g_max_send_count[7])


#ifdef MANUAL_DIRTY
#define ui_g_Ungroup_NewNumber1_dirty (ui_g_dirty_figure[0])
#define ui_g_Ungroup_NewNumber2_dirty (ui_g_dirty_figure[1])
#define ui_g_Ungroup_NewNumber3_dirty (ui_g_dirty_figure[2])
#define ui_g_Ungroup_NewNumber4_dirty (ui_g_dirty_figure[3])
#define ui_g_Ungroup_NewNumber5_dirty (ui_g_dirty_figure[4])
#define ui_g_Ungroup_NewNumber6_dirty (ui_g_dirty_figure[5])
#define ui_g_Ungroup_NewNumber7_dirty (ui_g_dirty_figure[6])
#define ui_g_Ungroup_NewNumber8_dirty (ui_g_dirty_figure[7])

#endif

void ui_init_g();
void ui_update_g();

#endif // UI_g_H
