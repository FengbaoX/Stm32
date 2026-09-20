//
// Created by RM UI Designer
// Dynamic Edition
//

#include "string.h"
#include "ui_interface.h"
#include "ui_g.h"

#define TOTAL_FIGURE 8
#define TOTAL_STRING 0

ui_interface_figure_t ui_g_now_figures[TOTAL_FIGURE];
uint8_t ui_g_dirty_figure[TOTAL_FIGURE];

uint8_t ui_g_max_send_count[TOTAL_FIGURE + TOTAL_STRING] = {
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    1,
};

#ifndef MANUAL_DIRTY
ui_interface_figure_t ui_g_last_figures[TOTAL_FIGURE];
#endif

#define SCAN_AND_SEND() ui_scan_and_send(ui_g_now_figures, ui_g_dirty_figure, NULL, NULL, TOTAL_FIGURE, TOTAL_STRING)

void ui_init_g() {
    ui_g_Ungroup_NewNumber1->figure_type = 6;
    ui_g_Ungroup_NewNumber1->operate_type = 1;
    ui_g_Ungroup_NewNumber1->layer = 0;
    ui_g_Ungroup_NewNumber1->color = 1;
    ui_g_Ungroup_NewNumber1->start_x = 36;
    ui_g_Ungroup_NewNumber1->start_y = 883;
    ui_g_Ungroup_NewNumber1->width = 2;
    ui_g_Ungroup_NewNumber1->font_size = 20;
    ui_g_Ungroup_NewNumber1->number = 12345;

    ui_g_Ungroup_NewNumber2->figure_type = 6;
    ui_g_Ungroup_NewNumber2->operate_type = 1;
    ui_g_Ungroup_NewNumber2->layer = 0;
    ui_g_Ungroup_NewNumber2->color = 1;
    ui_g_Ungroup_NewNumber2->start_x = 36;
    ui_g_Ungroup_NewNumber2->start_y = 832;
    ui_g_Ungroup_NewNumber2->width = 2;
    ui_g_Ungroup_NewNumber2->font_size = 20;
    ui_g_Ungroup_NewNumber2->number = 12345;

    ui_g_Ungroup_NewNumber3->figure_type = 6;
    ui_g_Ungroup_NewNumber3->operate_type = 1;
    ui_g_Ungroup_NewNumber3->layer = 0;
    ui_g_Ungroup_NewNumber3->color = 1;
    ui_g_Ungroup_NewNumber3->start_x = 162;
    ui_g_Ungroup_NewNumber3->start_y = 883;
    ui_g_Ungroup_NewNumber3->width = 2;
    ui_g_Ungroup_NewNumber3->font_size = 20;
    ui_g_Ungroup_NewNumber3->number = 12345;

    ui_g_Ungroup_NewNumber4->figure_type = 6;
    ui_g_Ungroup_NewNumber4->operate_type = 1;
    ui_g_Ungroup_NewNumber4->layer = 0;
    ui_g_Ungroup_NewNumber4->color = 1;
    ui_g_Ungroup_NewNumber4->start_x = 164;
    ui_g_Ungroup_NewNumber4->start_y = 832;
    ui_g_Ungroup_NewNumber4->width = 2;
    ui_g_Ungroup_NewNumber4->font_size = 20;
    ui_g_Ungroup_NewNumber4->number = 12345;

    ui_g_Ungroup_NewNumber5->figure_type = 6;
    ui_g_Ungroup_NewNumber5->operate_type = 1;
    ui_g_Ungroup_NewNumber5->layer = 0;
    ui_g_Ungroup_NewNumber5->color = 1;
    ui_g_Ungroup_NewNumber5->start_x = 285;
    ui_g_Ungroup_NewNumber5->start_y = 883;
    ui_g_Ungroup_NewNumber5->width = 2;
    ui_g_Ungroup_NewNumber5->font_size = 20;
    ui_g_Ungroup_NewNumber5->number = 12345;

    ui_g_Ungroup_NewNumber6->figure_type = 6;
    ui_g_Ungroup_NewNumber6->operate_type = 1;
    ui_g_Ungroup_NewNumber6->layer = 0;
    ui_g_Ungroup_NewNumber6->color = 1;
    ui_g_Ungroup_NewNumber6->start_x = 286;
    ui_g_Ungroup_NewNumber6->start_y = 832;
    ui_g_Ungroup_NewNumber6->width = 2;
    ui_g_Ungroup_NewNumber6->font_size = 20;
    ui_g_Ungroup_NewNumber6->number = 12345;

    ui_g_Ungroup_NewNumber7->figure_type = 6;
    ui_g_Ungroup_NewNumber7->operate_type = 1;
    ui_g_Ungroup_NewNumber7->layer = 0;
    ui_g_Ungroup_NewNumber7->color = 1;
    ui_g_Ungroup_NewNumber7->start_x = 408;
    ui_g_Ungroup_NewNumber7->start_y = 883;
    ui_g_Ungroup_NewNumber7->width = 2;
    ui_g_Ungroup_NewNumber7->font_size = 20;
    ui_g_Ungroup_NewNumber7->number = 12345;

    ui_g_Ungroup_NewNumber8->figure_type = 6;
    ui_g_Ungroup_NewNumber8->operate_type = 1;
    ui_g_Ungroup_NewNumber8->layer = 0;
    ui_g_Ungroup_NewNumber8->color = 1;
    ui_g_Ungroup_NewNumber8->start_x = 406;
    ui_g_Ungroup_NewNumber8->start_y = 832;
    ui_g_Ungroup_NewNumber8->width = 2;
    ui_g_Ungroup_NewNumber8->font_size = 20;
    ui_g_Ungroup_NewNumber8->number = 12345;

    uint32_t idx = 0;
    for (int i = 0; i < TOTAL_FIGURE; i++) {
        ui_g_now_figures[i].figure_name[2] = idx & 0xFF;
        ui_g_now_figures[i].figure_name[1] = (idx >> 8) & 0xFF;
        ui_g_now_figures[i].figure_name[0] = (idx >> 16) & 0xFF;
        ui_g_now_figures[i].operate_type = 1;
#ifndef MANUAL_DIRTY
        ui_g_last_figures[i] = ui_g_now_figures[i];
#endif
        ui_g_dirty_figure[i] = 1;
        idx++;
    }

    SCAN_AND_SEND();

    for (int i = 0; i < TOTAL_FIGURE; i++) {
        ui_g_now_figures[i].operate_type = 2;
    }
}

void ui_update_g() {
#ifndef MANUAL_DIRTY
    for (int i = 0; i < TOTAL_FIGURE; i++) {
        if (memcmp(&ui_g_now_figures[i], &ui_g_last_figures[i], sizeof(ui_g_now_figures[i])) != 0) {
            ui_g_dirty_figure[i] = ui_g_max_send_count[i];
            ui_g_last_figures[i] = ui_g_now_figures[i];
        }
    }
#endif
    SCAN_AND_SEND();
}
