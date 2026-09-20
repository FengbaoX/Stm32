// 由 OpenOCD Live Watch 自动生成，请勿手动编辑
#ifndef RTT_WATCH_H
#define RTT_WATCH_H

typedef struct {
    void*   addr;
    int     size;
    int     is_signed;
    int     is_float;
    const char* name;
} RTT_WatchItem;

#define RTT_WATCH_COUNT 0
// 头文件同时被 main.c 等包含，静态变量可能未使用，加 unused 避免告警
#if defined(__GNUC__)
__attribute__((unused))
#endif
static const RTT_WatchItem* _rtt_watch_items = NULL;

// RTT 服务函数原型（供 main.c 等调用）
void RTT_Watch_Init(void);
void RTT_Watch_Update(void);

#endif
