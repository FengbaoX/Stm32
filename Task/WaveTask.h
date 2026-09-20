#ifndef VOFATASK_H_
#define VOFATASK_H_
#include "main.h"
typedef struct __attribute__((packed)){
	uint16_t head;
	uint8_t packlen;
	float data[8];
	uint16_t CRC16;
}WaveTXDef;

typedef union __attribute__((packed)){
	WaveTXDef ProcessedData;
	uint8_t Data[sizeof(WaveTXDef)];
}VofaDef;


extern VofaDef WaveData;
#endif
