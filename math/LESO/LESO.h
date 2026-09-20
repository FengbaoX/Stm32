#ifndef LESO_H
#define LESO_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* ============================================================
 *  模型辅助三阶线性扩张状态观测器 (LESO)
 *
 *  被控对象（论文模型）:
 *      ddot(y) = m0*y + m1*dot(y) + f + b0*u
 *  其中 f 为集总扰动（含相位滞后、惯量辨识误差、外部机械扰动）。
 *
 *  观测器状态:
 *      z1 -> y      (系统输出，通常取角速度)
 *      z2 -> dot(y)
 *      z3 -> f      (集总扰动估计，用于前馈补偿)
 *
 *  用法:
 *      每个控制周期先调 LESO_Update(&leso, y_meas, u_applied)，
 *      再用返回的 z3 计算前馈:  u = u_c - z3 / b0。
 *      注意 u_applied 必须是上一周期"实际下发"(限幅后)的控制量。
 * ============================================================ */
typedef struct {
    /* 由物理参数算出的模型系数 */
    float m0;      /* -D/(J*tau)         */
    float m1;      /* -(J+D*tau)/(J*tau) */
    float b0;      /* C1*C2/(J*tau)      */
    float w0;      /* 观测器带宽 [rad/s] */

    /* 极点配置得到的观测器增益 */
    float l1;
    float l2;
    float l3;

    /* 观测器状态（用 double 累加，避免 float32 抵消误差） */
    double z1;     /* y   估计 */
    double z2;     /* dy  估计 */
    double z3;     /* f   估计（集总扰动） */

    /* z3 前馈前的可选一阶低通 */
    float z3_filt;    /* 滤波后的扰动估计 */
    float lpf_alpha;  /* 0 表示不滤波（直通） */

    float dt;      /* 采样周期 [s] */
} LESO_t;

/* 由物理参数配置系数、算增益、清零状态。
 * J   转动惯量, D 粘滞阻尼, tau 电流环时滞,
 * C1  转矩电流系数, C2 单位换算(如 180/pi),
 * w0  观测器带宽 [rad/s], dt 采样周期 [s]。 */
void  LESO_Init(LESO_t *leso,
                float J, float D, float tau,
                float C1, float C2,
                float w0, float dt);

/* 直接给系数的初始化（若你已单独辨识好 m0/m1/b0）。 */
void  LESO_InitDirect(LESO_t *leso,
                      float m0, float m1, float b0,
                      float w0, float dt);

/* 设置 z3 低通截止频率。cutoff_hz <= 0 关闭滤波。 */
void  LESO_SetZ3Lpf(LESO_t *leso, float cutoff_hz);

/* 单步观测器更新。
 *   y_meas    : 本周期测得的系统输出（角速度）
 *   u_applied : 上一周期实际下发(限幅后)的控制量
 * 返回值      : (可选滤波后的)扰动估计 z3，直接用于前馈。 */
float LESO_Update(LESO_t *leso, float y_meas, float u_applied);

/* 由扰动估计算前馈量 uf = z3 / b0。 */
float LESO_Feedforward(const LESO_t *leso, float z3);

void  LESO_Reset(LESO_t *leso);

extern LESO_t YAW_LESO;
											
#ifdef __cplusplus
}
#endif

#endif /* LESO_H */
