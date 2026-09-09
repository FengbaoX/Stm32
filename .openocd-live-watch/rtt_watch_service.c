// 由 OpenOCD Live Watch 自动生成，固件中直接 #include 本文件
#include "SEGGER_RTT.h"
#include "rtt-watch.h"
#include <string.h>
#include <stdio.h>

#ifndef RTT_WATCH_BUF_SIZE
#define RTT_WATCH_BUF_SIZE  4096  // 推送缓冲 — 变量多时请调大
#endif
static uint8_t _rtt_buf[RTT_WATCH_BUF_SIZE];

void RTT_Watch_Init(void) {
    // 高速推送需在 SEGGER_RTT_Conf.h 中设 BUFFER_SIZE_UP 4096 以上
    SEGGER_RTT_ConfigUpBuffer(0, "LiveWatch", NULL, 0, SEGGER_RTT_MODE_NO_BLOCK_SKIP);
    // 握手信号 — 插件看到此消息即可确认 RTT 管道全通
    SEGGER_RTT_Write(0, "LW:__RTT_OK__=1\n", 16);
}

// 时间戳 — 默认 HAL_GetTick()（毫秒）。需要更高精度可覆盖，例如：
//   #define RTT_GET_TICK()  ((uint32_t)((uint64_t)DWT->CYCCNT * 1000 / SystemCoreClock))
#ifndef RTT_GET_TICK
#include "main.h"   // 提供 HAL_GetTick() 原型（STM32CubeMX 工程均有 main.h）
#define RTT_GET_TICK()  HAL_GetTick()
#endif

void RTT_Watch_Update(void) {
    if (RTT_WATCH_COUNT == 0) { return; }
    int pos = snprintf((char*)_rtt_buf, sizeof(_rtt_buf), "TS:%u\n", (unsigned)RTT_GET_TICK());
    if (pos <= 0 || pos >= (int)sizeof(_rtt_buf)) { return; }
    for (int i = 0; i < RTT_WATCH_COUNT; i++) {
        const RTT_WatchItem* item = &_rtt_watch_items[i];
        uint32_t raw = 0;
        if (item->size == 1)      raw = *(uint8_t*)item->addr;
        else if (item->size == 2) raw = *(uint16_t*)item->addr;
        else                      raw = *(uint32_t*)item->addr;
        int n = 0;
        if (item->is_float) {
            float f; memcpy(&f, &raw, 4);
            n = snprintf((char*)_rtt_buf + pos, sizeof(_rtt_buf) - pos,
                "LW:%s=%.6g\n", item->name, (double)f);
        } else if (item->is_signed) {
            int32_t s = (item->size==1)?(int8_t)raw:(item->size==2)?(int16_t)raw:(int32_t)raw;
            n = snprintf((char*)_rtt_buf + pos, sizeof(_rtt_buf) - pos,
                "LW:%s=%d\n", item->name, (int)s);
        } else {
            n = snprintf((char*)_rtt_buf + pos, sizeof(_rtt_buf) - pos,
                "LW:%s=%u\n", item->name, (unsigned int)raw);
        }
        if (n > 0 && pos + n < (int)sizeof(_rtt_buf)) { pos += n; } else { break; }
    }
    if (pos > 0) { SEGGER_RTT_Write(0, _rtt_buf, pos); }
}
