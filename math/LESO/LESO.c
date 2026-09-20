#include "LESO.h"
#include <math.h>

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

LESO_t YAW_LESO;

/*
云台参数
折叠头云台4310
J = 9.74207935e-02f
D = 0.1.58841284e-01f
tau = 0.02
C1 = 1
C2 = 1

关于6020电机云台来说
C1 = 0.00013568
C2 = 180/M_PI
*/
/* 带宽配置: |sI - (A - LC)| = (s + w0)^3 请对比调节 */
static void leso_compute_gains(LESO_t *leso)
{
    float w0 = leso->w0;
    leso->l1 = 3.0f * w0 + leso->m1;
    leso->l2 = 3.0f * w0 * w0 + 3.0f * w0 * leso->m1
             + leso->m1 * leso->m1 + leso->m0;
    leso->l3 = w0 * w0 * w0;
}

void LESO_Init(LESO_t *leso,
               float J, float D, float tau,
               float C1, float C2,
               float w0, float dt)
{
    leso->dt = dt;
    leso->w0 = w0;

    leso->m0 = -D / (J * tau);
    leso->m1 = -(J + D * tau) / (J * tau);
    leso->b0 = (C1 * C2) / (J * tau);

    leso_compute_gains(leso);

    leso->lpf_alpha = 0.0f;   /* 默认不滤波 */
    LESO_Reset(leso);
}

void LESO_InitDirect(LESO_t *leso,
                     float m0, float m1, float b0,
                     float w0, float dt)
{
    leso->dt = dt;
    leso->w0 = w0;
    leso->m0 = m0;
    leso->m1 = m1;
    leso->b0 = b0;

    leso_compute_gains(leso);

    leso->lpf_alpha = 0.0f;
    LESO_Reset(leso);
}

void LESO_SetZ3Lpf(LESO_t *leso, float cutoff_hz)
{
    if (cutoff_hz <= 0.0f) {
        leso->lpf_alpha = 0.0f;   /* 直通 */
        return;
    }
    /* 一阶低通离散系数: alpha = dt / (dt + 1/(2*pi*fc)) */
    float rc = 1.0f / (2.0f * (float)M_PI * cutoff_hz);
    leso->lpf_alpha = leso->dt / (leso->dt + rc);
}

void LESO_Reset(LESO_t *leso)
{
    leso->z1 = 0.0;
    leso->z2 = 0.0;
    leso->z3 = 0.0;
    leso->z3_filt = 0.0f;
}

float LESO_Update(LESO_t *leso, float y_meas, float u_applied)
{
	leso_compute_gains(leso);
    /* 观测误差 */
    double e = (double)y_meas - leso->z1;

    /* --- 得到k状态同步更新请看前向欧拉法离散形式 --- */
    double dz1 = leso->z2
               + (double)leso->l1 * e;

    double dz2 = (double)leso->m0 * leso->z1
               + (double)leso->m1 * leso->z2
               + leso->z3
               + (double)leso->b0 * (double)u_applied
               + (double)leso->l2 * e;

    double dz3 = (double)leso->l3 * e;

    /* --- 更新状态一步完成 --- */
    leso->z1 += dz1 * (double)leso->dt;
    leso->z2 += dz2 * (double)leso->dt;
    leso->z3 += dz3 * (double)leso->dt;

    /* z3 可选低通平滑输出 */
    if (leso->lpf_alpha > 0.0f) {
        leso->z3_filt += leso->lpf_alpha * ((float)leso->z3 - leso->z3_filt);
        return leso->z3_filt;
    }
    leso->z3_filt = (float)leso->z3;
    return leso->z3_filt;
}

float LESO_Feedforward(const LESO_t *leso, float z3)
{
    return z3 / leso->b0;
}
