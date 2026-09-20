#ifndef MPC_H_
#define MPC_H_

#include <stdint.h>

typedef struct {
    // ==========================================
    // 1. 系统配置参数 (Configuration) - 初始化后不变
    // ==========================================
    uint8_t N_P;        // 预测步长 (Prediction Horizon)
    uint8_t N_C;        // 控制步长 (Control Horizon)
    float J;            // 转动惯量 (kg*m^2)
    float b;            // 摩擦系数 (N*m*s/rad)
    float dt;           // 采样时间 (s)

    // ==========================================
    // 2. 物理限制与约束 (Constraints)
    // ==========================================
    float u_max;        // 最大允许扭矩 (N*m)
    float u_min;        // 最小允许扭矩 (N*m，允许反转/刹车请填负数)
    float speed_max;    // 最大允许转速 (rad/s) —— 注：PGS目前仅处理输入约束，状态约束留作扩展

    // ==========================================
    // 3. 在线可调参数 (Online Tunable Weights)
    // ==========================================
    volatile float Q_pos;        // 阶段路径位置追踪权重
    volatile float Q_vel;        // 速度惩罚电子阻尼
    volatile float Q_terminal;   // 终端绝对误差惩罚
    volatile float R;            // 控制能量惩罚

    // 内部状态缓存 (用于 DSP 内部自动判断是否需要重构矩阵，实现零延迟自适应调参)
    float last_Q_pos;
    float last_Q_vel;
    float last_Q_terminal;
    float last_R;

    // ==========================================
    // 4. 模型与权重矩阵 (Model & Weights)
    // ==========================================
    float A[4];         // 2x2 单步状态转移矩阵
    float B[2];         // 2x1 单步控制输入矩阵
    float* J_Q;         // 全局状态权重矩阵 (大小: 2*N_P x 2*N_P)
    // 注：全局控制权重矩阵 J_R 已被优化移除，直接在 Hessian 矩阵对角线上叠加标量 R 节省内存

    // ==========================================
    // 5. QP 求解器常数矩阵 (包含极速在线重构能力)
    // ==========================================
    float* M;           // 自由响应矩阵 F (大小: 2*N_P x 2)
    float* C;           // 强迫响应矩阵 Phi (大小: 2*N_P x N_C)
    float* E;           // 辅助一次项 2 * Phi^T * J_Q (大小: N_C x 2*N_P)
    float* H;           // Hessian 二次项矩阵 (大小: N_C x N_C)

    // ==========================================
    // 6. 运行时动态变量 (Runtime Variables)
    // ==========================================
    float* g;           // QP 梯度向量 (大小: N_C x 1)
    float* X_free;      // 自由响应预测缓存 (大小: 2*N_P)
    float* X_err;       // 预测误差缓存 (大小: 2*N_P)
    float* U;           // 控制序列缓存 (大小: N_C)

    float u_prev;       // 上一控制周期发出的扭矩 (预留给延迟补偿)
    float u_out;        // MPC 算出的当前应执行的最优扭矩
    
} MPC_SISOMotor;

/**
 * @brief  MPC 引擎初始化 (动态分配内存并预计算静态物理模型矩阵)
 * @return 0: 成功; -1: 堆内存不足
 */
int MPC_Init(MPC_SISOMotor* MPC, uint8_t N_P, uint8_t N_C, 
             float J, float b, float dt, 
             float u_max, float u_min, float speed_max, 
             float Q_pos, float Q_vel, float Q_terminal, float R);

/**
 * @brief  销毁 MPC 引擎，安全回收堆内存 (防泄漏)
 */
void MPC_DeInit(MPC_SISOMotor* MPC);

/**
 * @brief  MPC 极速迭代核心 (放入定时器中断高频调用，内部集成零延迟自适应调参更新)
 * @param  MPC: 控制器实例指针
 * @param  Ref_P: 目标绝对位置 (单位: rad)
 * @param  Pos: 当前传感器真实位置 (单位: rad)
 * @param  Vel: 当前传感器真实转速 (单位: rad/s)
 * @retval 算出的最优输出扭矩 (单位: N*m)
 */
float MPC_Calculate_DSP(MPC_SISOMotor* MPC, float Ref_P, float Pos, float Vel);

// 声明外部实例化对象
extern MPC_SISOMotor MPC_Yaw;

#endif /* MPC_H_ */
