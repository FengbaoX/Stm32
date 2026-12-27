import * as fs from 'fs';
import * as path from 'path';

export interface FirmwareChannel {name: string, addr: string, size: number, type: string}

function writeGeneratedFile(file: string, contents: string): void {
    // Avoid rebuilding STM32 firmware when the generated service did not change.
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === contents) { return; }
    fs.writeFileSync(file, contents, 'utf8');
}

export function writeRttFirmware(dir: string, items: FirmwareChannel[]) {
    const rttWatchHLines = [
        '// 由 OpenOCD Live Watch 自动生成，请勿手动编辑',
        '#ifndef RTT_WATCH_H',
        '#define RTT_WATCH_H',
        '',
        'typedef struct {',
        '    void*   addr;',
        '    int     size;',
        '    int     is_signed;',
        '    int     is_float;',
        '    const char* name;',
        '} RTT_WatchItem;',
        '',
        `#define RTT_WATCH_COUNT ${items.length}`,
        '#define RTT_WATCH_FLAG_WORDS ((RTT_WATCH_COUNT + 31u) / 32u)',
        '#define RTT_WATCH_FLAG_SLOTS (RTT_WATCH_FLAG_WORDS ? RTT_WATCH_FLAG_WORDS : 1u)',
        '#include <stdint.h>',
        'extern volatile uint32_t rtt_watch_enabled_flags[RTT_WATCH_FLAG_SLOTS];',
        '',
        '// 头文件同时被 main.c 等包含，静态变量可能未使用，加 unused 避免告警',
        '#if defined(__GNUC__)',
        '__attribute__((unused))',
        '#endif',
    ];
    if (items.length > 0) {
        rttWatchHLines.push('static const RTT_WatchItem _rtt_watch_items[RTT_WATCH_COUNT] = {');
        for (const item of items) {
            const isFloat = item.type.includes('float');
            const isSigned = !item.type.includes('unsigned') && !item.type.includes('uint') && !isFloat;
            rttWatchHLines.push(`    { (void*)${item.addr}, ${item.size}, ${isSigned ? 1 : 0}, ${isFloat ? 1 : 0}, "${item.name}" },`);
        }
        rttWatchHLines.push('};');
    } else {
        rttWatchHLines.push('static const RTT_WatchItem* _rtt_watch_items = NULL;');
    }
    rttWatchHLines.push(
        '',
        '// RTT 服务函数原型（供 main.c 等调用）',
        'void RTT_Watch_Init(void);',
        'void RTT_Watch_Update(void);',
        '',
        '#endif',
        ''
    );
    writeGeneratedFile(path.join(dir, 'rtt-watch.h'), rttWatchHLines.join('\n'));

    writeGeneratedFile(path.join(dir, 'rtt_watch_service.c'), [
        '// 由 OpenOCD Live Watch 自动生成，固件中直接 #include 本文件',
        '#include "SEGGER_RTT.h"',
        '#include "rtt-watch.h"',
        '#include "main.h"',
        '#include <string.h>',
        '',
        '#define RTT_WATCH_BIN_HEADER_SIZE 16U',
        '#define RTT_WATCH_BIN_VALUE_SIZE  4U',
        '#define RTT_WATCH_BIN_MAX_CHANNELS 32U',
        '',
        'static uint8_t _rtt_bin_frame[RTT_WATCH_BIN_HEADER_SIZE +',
        '                              RTT_WATCH_BIN_VALUE_SIZE * RTT_WATCH_BIN_MAX_CHANNELS];',
        'static uint32_t _rtt_bin_seq;',
        '// The first 16-byte hello is the only queued frame before a host attaches.',
        '#ifndef RTT_WATCH_WAIT_FOR_HOST',
        '#define RTT_WATCH_WAIT_FOR_HOST 1',
        '#endif',
        '#if RTT_WATCH_WAIT_FOR_HOST && defined(SEGGER_RTT_HASDATA_UP)',
        'static uint8_t _rtt_wait_for_hello;',
        '#endif',
        'volatile uint32_t rtt_watch_enabled_flags[RTT_WATCH_FLAG_SLOTS];',
        '',
        'static void RTT_Watch_PutU32(uint8_t *p, uint32_t value) {',
        '    p[0] = (uint8_t)value;',
        '    p[1] = (uint8_t)(value >> 8);',
        '    p[2] = (uint8_t)(value >> 16);',
        '    p[3] = (uint8_t)(value >> 24);',
        '}',
        '',
        'static uint32_t RTT_Watch_TimestampUs(void) {',
        '#if defined(DWT) && defined(DWT_CTRL_CYCCNTENA_Msk)',
        '    if ((DWT->CTRL & DWT_CTRL_CYCCNTENA_Msk) != 0U) {',
        '        static uint32_t last_cycles;',
        '        static uint32_t wraps;',
        '        uint32_t now = DWT->CYCCNT;',
        '        if (now < last_cycles) { wraps++; }',
        '        last_cycles = now;',
        '        uint64_t cycles = ((uint64_t)wraps << 32) | now;',
        '        return (uint32_t)((cycles * 1000000ULL) / SystemCoreClock);',
        '    }',
        '#endif',
        '    return (uint32_t)(HAL_GetTick() * 1000ULL);',
        '}',
        '',
        'void RTT_Watch_Init(void) {',
        '    for (uint32_t i = 0; i < RTT_WATCH_FLAG_SLOTS; i++) {',
        '        rtt_watch_enabled_flags[i] = 0xFFFFFFFFu;',
        '    }',
        '    SEGGER_RTT_ConfigUpBuffer(0, "LiveWatch", NULL, 0, SEGGER_RTT_MODE_NO_BLOCK_SKIP);',
        '    uint8_t hello[RTT_WATCH_BIN_HEADER_SIZE] = {',
        '        \'L\', \'W\', \'B\', \'1\', 0U, 0U, 0U, 0U,',
        '        0U, 0U, 0U, 0U, 0U, 0U, 0U, 0U',
        '    };',
        '    (void)SEGGER_RTT_Write(0, hello, sizeof(hello));',
        '#if RTT_WATCH_WAIT_FOR_HOST && defined(SEGGER_RTT_HASDATA_UP)',
        '    _rtt_wait_for_hello = 1U;',
        '#endif',
        '}',
        '',
        'void RTT_Watch_Update(void) {',
        '    if (RTT_WATCH_COUNT == 0) { return; }',
        '#if RTT_WATCH_WAIT_FOR_HOST && defined(SEGGER_RTT_HASDATA_UP)',
        '    if (_rtt_wait_for_hello) {',
        '        if (SEGGER_RTT_HASDATA_UP(0)) { return; }',
        '        _rtt_wait_for_hello = 0U;',
        '    }',
        '#endif',
        '    uint32_t mask = 0;',
        '    uint32_t channels = RTT_WATCH_COUNT < RTT_WATCH_BIN_MAX_CHANNELS',
        '                      ? RTT_WATCH_COUNT : RTT_WATCH_BIN_MAX_CHANNELS;',
        '    for (uint32_t i = 0; i < channels; i++) {',
        '        if ((rtt_watch_enabled_flags[i >> 5] & (1u << (i & 31))) != 0U) {',
        '            mask |= 1u << i;',
        '        }',
        '    }',
        '    if (mask == 0U) { return; }',
        '',
        '    _rtt_bin_frame[0] = \'L\';',
        '    _rtt_bin_frame[1] = \'W\';',
        '    _rtt_bin_frame[2] = \'B\';',
        '    _rtt_bin_frame[3] = \'1\';',
        '    RTT_Watch_PutU32(&_rtt_bin_frame[4], ++_rtt_bin_seq);',
        '    RTT_Watch_PutU32(&_rtt_bin_frame[8], RTT_Watch_TimestampUs());',
        '    RTT_Watch_PutU32(&_rtt_bin_frame[12], mask);',
        '    uint32_t pos = RTT_WATCH_BIN_HEADER_SIZE;',
        '    for (uint32_t i = 0; i < channels; i++) {',
        '        if ((mask & (1u << i)) == 0U) { continue; }',
        '        const RTT_WatchItem* item = &_rtt_watch_items[i];',
        '        uint32_t raw = 0;',
        '        // Read exactly the declared width, including unaligned packed members.',
        '        memcpy(&raw, item->addr, (size_t)item->size);',
        '        RTT_Watch_PutU32(&_rtt_bin_frame[pos], raw);',
        '        pos += RTT_WATCH_BIN_VALUE_SIZE;',
        '    }',
        '    (void)SEGGER_RTT_Write(0, _rtt_bin_frame, pos);',
        '}',
        '',
    ].join('\n'));

    writeGeneratedFile(path.join(dir, 'rtt-watch.json'), JSON.stringify({ variables: items }, null, 2));
}
