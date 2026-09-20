#include "Ramp_Control.h"
#include "arm_math.h"

/**
 * @brief 根据当前速度和目标速度，计算加速度或减速度，并调用RAMP_float函数进行速度调整。
 *
 * 该函数根据当前速度（now）和目标速度（final）之间的差值（buffer），
 * 判断需要加速还是减速。如果需要加速，则使用加速度（Acceleration）；
 * 如果需要减速，则使用减速度（Deceleration）。最后，调用RAMP_float函数
 * 进行速度调整，并返回调整后的速度。
 *
 * @param final 目标速度
 * @param now 当前速度
 * @param Acceleration 加速度
 * @param Deceleration 减速度
 * @return 调整后的速度
 */
float RAMP_Accel_Decel_float(float final, float now, float Acceleration, float Deceleration)
{
	float ramp = 0;	  // 用于存储当前加速度或减速度的值
	float buffer = 0; // 用于存储目标速度与当前速度之间的差值

	buffer = final - now; // 计算目标速度与当前速度之间的差值

	if (buffer > 0) // 如果差值大于0，表示需要加速
	{
		ramp = Acceleration; // 设置当前加速度为传入的加速度值
	}
	else if (buffer <= 0) // 如果差值小于等于0，表示需要减速
	{
		ramp = Deceleration; // 设置当前加速度为传入的减速度值
	}
	return RAMP_float(final, now, ramp); // 调用RAMP_float函数进行速度调整，并返回调整后的速度
}

/**
 * @brief 对输入的当前值进行斜坡限制，使其逐步接近目标值。
 *
 * 该函数通过比较目标值和当前值之间的差值，并根据斜坡值（ramp）限制当前值的增减幅度，
 * 以实现平滑过渡到目标值的效果。斜坡值决定了每一步的最大增减量。
 *
 * @param final 目标值，函数希望当前值逐步接近的值。
 * @param now 当前值，函数将对其进行调整。
 * @param ramp 斜坡值，限制当前值每一步的最大增减量。
 * @return 调整后的当前值，经过斜坡限制后接近目标值的值。
 */
uint16_t RAMP_uint16(uint16_t final, uint16_t now, uint16_t ramp)
{
	float buffer = 0;
	buffer = final - now;

	if (buffer > 0)
	{
		if (buffer > ramp)
			now += ramp;
		else
			now += buffer;
	}
	else if (buffer <= 0)
	{
		if (buffer < -ramp)
			now += -ramp;
		else
			now += buffer;
	}
	return now;
}

/**
 * @brief 对当前值进行斜坡限制，使其逐渐接近目标值。
 *
 * 该函数通过斜坡限制算法，确保当前值不会突变到目标值，而是以一定的斜坡速率逐渐接近目标值。
 * 斜坡限制常用于控制系统中，以避免系统参数的突变导致的系统不稳定。
 *
 * @param final 目标值，即期望当前值最终达到的值。
 * @param now 当前值，即当前的实际值。
 * @param ramp 斜坡速率，即每一步允许的最大变化量。
 * @return 限制后的当前值，即经过斜坡限制后的新当前值。
 */
float RAMP_float(float final, float now, float ramp)
{
	float buffer = 0; // 定义一个缓冲变量用于存储目标值与当前值的差值

	buffer = final - now; // 计算目标值与当前值的差值

	if (buffer > 0) // 如果差值为正，即当前值小于目标值
	{
		if (buffer > ramp) // 如果差值大于斜坡速率
			now += ramp;   // 当前值增加斜坡速率
		else
			now += buffer; // 否则，当前值增加差值，即直接达到目标值
	}
	else if (buffer <= 0) // 如果差值为负或零，即当前值大于或等于目标值
	{
		if (buffer < -ramp) // 如果差值小于斜坡速率的负值
			now += -ramp;	// 当前值减少斜坡速率
		else
			now += buffer; // 否则，当前值减少差值，即直接达到目标值
	}

	return now; // 返回经过斜坡限制后的当前值
}

/**
 * @brief 增量斜坡函数，用于根据给定的斜坡值调整当前值和缓冲区值。
 *
 * 该函数根据斜坡值（ramp）调整当前值（now）和缓冲区值（buffer）。
 * 如果缓冲区值大于0，则根据斜坡值递增当前值，并相应减少缓冲区值。
 * 如果缓冲区值小于0，则根据斜坡值递减当前值，并相应增加缓冲区值。
 * 如果缓冲区值的绝对值小于等于斜坡值，则将当前值增加缓冲区值，并将缓冲区值置为0。
 *
 * @param buffer 指向缓冲区值的指针，用于存储剩余的斜坡值。
 * @param now 当前值，将被调整。
 * @param ramp 斜坡值，用于确定每次调整的幅度。
 * @return 调整后的当前值。
 */
float RampInc_float(float *buffer, float now, float ramp)
{
	if (*buffer > 0) // 如果缓冲区值大于0
	{
		if (*buffer > ramp) // 如果缓冲区值大于斜坡值
		{
			now += ramp;	 // 当前值增加斜坡值
			*buffer -= ramp; // 缓冲区值减少斜坡值
		}
		else // 如果缓冲区值小于等于斜坡值
		{
			now += *buffer; // 当前值增加缓冲区值
			*buffer = 0;	// 缓冲区值置为0
		}
	}
	else // 如果缓冲区值小于等于0
	{
		if (*buffer < -ramp) // 如果缓冲区值的绝对值大于斜坡值
		{
			now += -ramp;	  // 当前值减少斜坡值
			*buffer -= -ramp; // 缓冲区值增加斜坡值
		}
		else // 如果缓冲区值的绝对值小于等于斜坡值
		{
			now += *buffer; // 当前值增加缓冲区值
			*buffer = 0;	// 缓冲区值置为0
		}
	}
	return now; // 返回调整后的当前值
}

/**
 * @brief 计算斜坡生成器的输出值。
 *
 * 该函数用于计算斜坡生成器的输出值。斜坡生成器通过递增计数器来生成一个从0到1的斜坡信号。
 * 当计数器达到指定的XSCALE值时，计数器将被重置为XSCALE，以避免溢出。
 * 输出值是通过将当前计数器的值除以XSCALE来计算的，从而生成一个归一化的斜坡信号。
 *
 * @param ramp 指向RampGen_t结构体的指针，包含斜坡生成器的状态信息。
 * @return 返回计算得到的斜坡信号输出值，范围在0到1之间。
 */
float RampCalc(RampGen_t *ramp)
{
	// 递增计数器的值
	ramp->count++;

	// 如果计数器的值超过了XSCALE，则将其重置为XSCALE
	if (ramp->count > ramp->XSCALE)
		ramp->count = ramp->XSCALE;

	// 计算归一化的斜坡信号输出值
	ramp->out = (1.0f * (ramp->count) / ramp->XSCALE);

	// 返回斜坡信号输出值
	return ramp->out;
}
void RampSetScale(struct RampGen_t *ramp, int32_t scale)
{
	ramp->XSCALE = scale;
}
void RampResetCounter(struct RampGen_t *ramp)
{
	ramp->count = 0;
}

void RampInit(RampGen_t *ramp, int32_t XSCALE)
{
	ramp->count = 0;
	ramp->XSCALE = XSCALE;
}

void RampSetCounter(struct RampGen_t *ramp, int32_t count)
{
	ramp->count = count;
}

uint8_t RampIsOverflow(struct RampGen_t *ramp)
{
	if (ramp->count >= ramp->XSCALE)
		return 1;
	else
		return 0;
}

// 根据时间从-1到+1内循环输出
float RampCalcLoop(RampGenLoop_t *ramp)
{
	if (ramp->flag < 1)
	{
		ramp->count++;
	}
	else if (ramp->flag > -1)
	{
		ramp->count--;
	}

	if (ramp->count >= ramp->XSCALE)
	{
		ramp->count = ramp->XSCALE;
		ramp->flag = 1;
	}
	else if (ramp->count <= -ramp->XSCALE)
	{
		ramp->count = -ramp->XSCALE;
		ramp->flag = -1;
	}

	ramp->out = (1.0f * (ramp->count) / ramp->XSCALE);
	return ramp->out;
}
void RampSetScaleLoop(struct RampGenLoop_t *ramp, int32_t scale)
{
	ramp->XSCALE = scale;
}
void RampResetCounterLoop(struct RampGenLoop_t *ramp)
{
	ramp->count = 0;
	ramp->flag = 0;
}

void RampInitLoop(RampGenLoop_t *ramp, int32_t XSCALE)
{
	ramp->count = 0;
	ramp->flag = 0;
	ramp->XSCALE = XSCALE;
}
