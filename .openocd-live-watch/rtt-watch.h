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
static const RTT_WatchItem* _rtt_watch_items = NULL;

#endif
