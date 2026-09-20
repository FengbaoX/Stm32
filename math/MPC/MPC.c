#include "MPC.h"
#include "arm_math.h"
#include <stdlib.h>
#include <string.h>

MPC_SISOMotor MPC_Yaw;
#define QP_MAX_ITER 50 // PGS 求解器最大迭代步数，结合热启动通常 5~10 步收敛

int MPC_Init(MPC_SISOMotor* MPC, uint8_t N_P, uint8_t N_C, 
             float J, float b, float dt, 
             float u_max, float u_min, float speed_max, 
             float Q_pos, float Q_vel, float Q_terminal, float R)
{
    // 基础物理与系统参数赋值
    MPC->N_P = N_P;
    MPC->N_C = N_C;
    MPC->J = J;
    MPC->dt = dt;
    MPC->b = b;
    MPC->u_max = u_max;
    MPC->u_min = u_min;
    MPC->speed_max = speed_max;

    // 绑定在线可调权重
    MPC->Q_pos      = Q_pos;
    MPC->Q_vel      = Q_vel;
    MPC->Q_terminal = Q_terminal;
    MPC->R          = R;
    
    // 初始化时强制设为非法值，确保第一次进入计算闭环时必定触发一次完整矩阵重构
    MPC->last_Q_pos      = -1.0f; 
    MPC->last_Q_vel      = -1.0f;
    MPC->last_Q_terminal = -1.0f;
    MPC->last_R          = -1.0f;

    uint16_t dim_X = 2 * N_P;
    uint16_t dim_U = N_C;

    // 在堆区动态分配核心算力矩阵 (规避 MCU 中断爆栈)
    MPC->J_Q    = (float*)malloc(sizeof(float) * dim_X * dim_X);
    MPC->M      = (float*)malloc(sizeof(float) * dim_X * 2);      
    MPC->C      = (float*)malloc(sizeof(float) * dim_X * dim_U);  
    MPC->E      = (float*)malloc(sizeof(float) * dim_U * dim_X);  
    MPC->H      = (float*)malloc(sizeof(float) * dim_U * dim_U);  
    MPC->g      = (float*)malloc(sizeof(float) * dim_U);
    MPC->X_free = (float*)malloc(sizeof(float) * dim_X);
    MPC->X_err  = (float*)malloc(sizeof(float) * dim_X);
    MPC->U      = (float*)malloc(sizeof(float) * dim_U);

    // 安全熔断：如果 SRAM 资源耗尽，释放所有残余并阻断系统
    if (MPC->J_Q == NULL || MPC->M == NULL || MPC->C == NULL || 
        MPC->E   == NULL || MPC->H == NULL || MPC->g == NULL || 
        MPC->X_free == NULL || MPC->X_err == NULL || MPC->U == NULL) 
    {
        MPC_DeInit(MPC); 
        return -1; 
    }

    // 离散化计算物理空间状态转移矩阵 A 和 B
    MPC->A[0] = 1.0f;               MPC->A[1] = dt;
    MPC->A[2] = 0.0f;               MPC->A[3] = 1.0f - (b * dt) / J;
    MPC->B[0] = 0.0f;               MPC->B[1] = dt / J;

    // 矩阵格式化深度清零，杜绝野指针和非法残余数据
    memset(MPC->J_Q, 0, sizeof(float) * dim_X * dim_X);
    memset(MPC->C,   0, sizeof(float) * dim_X * dim_U);
    memset(MPC->U,   0, sizeof(float) * dim_U);

    // =================================================================
    // 构建大矩阵 M (自由响应矩阵)
    // 数学注记：标准 MPC 预测起点为 x(k+1)，故 M 序列必须从 A^1 开始
    // 即 M[0] = A^1, M[1] = A^2 ... M[k] = A^(k+1)
    // =================================================================
    float Ak[4] = {MPC->A[0], MPC->A[1], MPC->A[2], MPC->A[3]}; // 起手就是 A^1
    float Ak_next[4]; 
    for (int k = 0; k < N_P; k++) {
        MPC->M[(2 * k) * 2 + 0] = Ak[0]; 
        MPC->M[(2 * k) * 2 + 1] = Ak[1];
        MPC->M[(2 * k + 1) * 2 + 0] = Ak[2]; 
        MPC->M[(2 * k + 1) * 2 + 1] = Ak[3];

        // 递推状态矩阵: Ak_next = Ak * A
        Ak_next[0] = Ak[0] * MPC->A[0] + Ak[1] * MPC->A[2];
        Ak_next[1] = Ak[0] * MPC->A[1] + Ak[1] * MPC->A[3];
        Ak_next[2] = Ak[2] * MPC->A[0] + Ak[3] * MPC->A[2];
        Ak_next[3] = Ak[2] * MPC->A[1] + Ak[3] * MPC->A[3];
        Ak[0] = Ak_next[0]; Ak[1] = Ak_next[1]; Ak[2] = Ak_next[2]; Ak[3] = Ak_next[3];
    }

    // =================================================================
    // 构建强迫响应基础序列 AkB
    // 序列必须包含：B, A^1*B, A^2*B, ... , A^(N_P-1)*B
    // =================================================================
    float* AkB = (float*)malloc(sizeof(float) * dim_X);
    if(AkB == NULL) {
        MPC_DeInit(MPC);
        return -1;
    }
    
    // k = 0 直接提取 A^0 * B = B
    AkB[0] = MPC->B[0]; 
    AkB[1] = MPC->B[1];
    
    // k = 1 到 N_P-1 提取 A^k * B
    for (int k = 1; k < N_P; k++) {
        // 【关键阶次对齐】：因为 M[0] 存的是 A^1，所以提取 A^k 必须用 M 的第 (k-1) 块
        float a00 = MPC->M[(2 * (k - 1)) * 2 + 0];     float a01 = MPC->M[(2 * (k - 1)) * 2 + 1];
        float a10 = MPC->M[(2 * (k - 1) + 1) * 2 + 0]; float a11 = MPC->M[(2 * (k - 1) + 1) * 2 + 1];
        
        AkB[2 * k + 0] = a00 * MPC->B[0] + a01 * MPC->B[1];
        AkB[2 * k + 1] = a10 * MPC->B[0] + a11 * MPC->B[1];
    }

    // 拼装大矩阵 C (基于截断与余项折叠收敛机制生成下三角分块阵)
    for (int i = 0; i < N_P; i++) {       
        for (int j = 0; j < N_C; j++) {   
            if (i >= j) {
                if (j < N_C - 1) {
                    MPC->C[(2 * i) * dim_U + j] = AkB[2 * (i - j) + 0];
                    MPC->C[(2 * i + 1) * dim_U + j] = AkB[2 * (i - j) + 1];
                } else {
                    // 控制时域终点外的预测，稳态保持，累加多余项
                    float sum0 = 0.0f, sum1 = 0.0f;
                    for (int m = 0; m <= i - (N_C - 1); m++) {
                        sum0 += AkB[2 * m + 0];
                        sum1 += AkB[2 * m + 1];
                    }
                    MPC->C[(2 * i) * dim_U + j] = sum0;
                    MPC->C[(2 * i + 1) * dim_U + j] = sum1;
                }
            }
        }
    }
    free(AkB); 

    return 0; 
}

void MPC_DeInit(MPC_SISOMotor* MPC)
{
    // 全面阻击野指针与内存泄漏，护航系统健壮性
    if (MPC->J_Q)    { free(MPC->J_Q);    MPC->J_Q = NULL;    }
    if (MPC->M)      { free(MPC->M);      MPC->M = NULL;      }
    if (MPC->C)      { free(MPC->C);      MPC->C = NULL;      }
    if (MPC->E)      { free(MPC->E);      MPC->E = NULL;      }
    if (MPC->H)      { free(MPC->H);      MPC->H = NULL;      }
    if (MPC->g)      { free(MPC->g);      MPC->g = NULL;      }
    if (MPC->X_free) { free(MPC->X_free); MPC->X_free = NULL; }
    if (MPC->X_err)  { free(MPC->X_err);  MPC->X_err = NULL;  }
    if (MPC->U)      { free(MPC->U);      MPC->U = NULL;      }
    
    MPC->N_P = 0;
    MPC->N_C = 0;
}

float MPC_Calculate_DSP(MPC_SISOMotor* MPC, float Ref_P, float Pos, float Vel)
{
    uint16_t dim_X = 2 * MPC->N_P;
    uint16_t dim_U = MPC->N_C;

    // =================================================================
    // 零延迟自适应重构引擎
    // 在 1kHz 中断内极速嗅探权重变化，无变化不耗费一丝多余算力
    // =================================================================
    if (MPC->Q_pos != MPC->last_Q_pos || MPC->Q_vel != MPC->last_Q_vel || 
        MPC->Q_terminal != MPC->last_Q_terminal || MPC->R != MPC->last_R) 
    {
        // 1. 刷新对角状态权重矩阵 J_Q
        for (int i = 0; i < MPC->N_P; i++) {
            if (i < MPC->N_P - 1) {
                MPC->J_Q[(2 * i) * dim_X + (2 * i)]         = MPC->Q_pos;     
                MPC->J_Q[(2 * i + 1) * dim_X + (2 * i + 1)] = MPC->Q_vel; 
            } else {
                MPC->J_Q[(2 * i) * dim_X + (2 * i)]         = MPC->Q_terminal;     
                MPC->J_Q[(2 * i + 1) * dim_X + (2 * i + 1)] = MPC->Q_vel * 2.0f; // 终端极限刹停阻尼翻倍
            }
        }

        // 2. 极速重构一次项系数矩阵 E = 2 * C^T * J_Q 
        // 【降维打击】：由于 J_Q 完全为对角阵，可由标准矩阵乘法三重循环直降为两重循环
        for (int i = 0; i < dim_U; i++) {
            for (int j = 0; j < dim_X; j++) {
                float jq_jj = MPC->J_Q[j * dim_X + j]; 
                MPC->E[i * dim_X + j] = 2.0f * MPC->C[j * dim_U + i] * jq_jj;
            }
        }

        // 3. 硬件加速重构二次项 Hessian 矩阵 H = E * C + 2 * J_R
        arm_matrix_instance_f32 mat_E, mat_C, mat_H;
        arm_mat_init_f32(&mat_E, dim_U, dim_X, MPC->E);
        arm_mat_init_f32(&mat_C, dim_X, dim_U, MPC->C);
        arm_mat_init_f32(&mat_H, dim_U, dim_U, MPC->H);
        
        arm_mat_mult_f32(&mat_E, &mat_C, &mat_H); // E * C

        // J_R 以纯标量形式直接叠加于 H 的对角线，彻底省去 N_C * N_C 的 SRAM 占用
        for (int i = 0; i < dim_U; i++) {
            MPC->H[i * dim_U + i] += 2.0f * MPC->R;
        }

        // 4. 重置缓存，完成闭环
        MPC->last_Q_pos      = MPC->Q_pos;
        MPC->last_Q_vel      = MPC->Q_vel;
        MPC->last_Q_terminal = MPC->Q_terminal;
        MPC->last_R          = MPC->R;
    }
    // =================================================================

    // 构建 DSP 运行时环境
    arm_matrix_instance_f32 mat_M, mat_xk, mat_X_free, mat_E, mat_X_err, mat_g;
    float x_k[2] = {Pos, Vel};

    arm_mat_init_f32(&mat_M,      dim_X, 2,     MPC->M);
    arm_mat_init_f32(&mat_xk,     2,     1,     x_k);
    arm_mat_init_f32(&mat_X_free, dim_X, 1,     MPC->X_free);

    // 核心物理推演：计算自由响应轨迹 X_free = M * x_k
    arm_mat_mult_f32(&mat_M, &mat_xk, &mat_X_free);

    // 误差定义：目标位置 = Ref_P，目标速度死锁 = 0.0f
    for (int i = 0; i < MPC->N_P; i++) {
        MPC->X_err[2 * i + 0] = MPC->X_free[2 * i + 0] - Ref_P; 
        MPC->X_err[2 * i + 1] = MPC->X_free[2 * i + 1] - 0.0f;  
    }
    
    arm_mat_init_f32(&mat_E,     dim_U, dim_X, MPC->E);
    arm_mat_init_f32(&mat_X_err, dim_X, 1,     MPC->X_err);
    arm_mat_init_f32(&mat_g,     dim_U, 1,     MPC->g);
    
    // 刷出最新的 QP 梯度下降方向向量：g = E * X_err
    arm_mat_mult_f32(&mat_E, &mat_X_err, &mat_g);
    
    // =================================================================
    // 热启动序列前移 (Warm Start Sequence Shifting)
    // 拦截极端单控制步(N_C=1)情况，绝对避免 U[-1] 数组下溢死机
    // =================================================================
    if (dim_U > 1) {
        for (int i = 0; i < dim_U - 1; i++) {
            MPC->U[i] = MPC->U[i + 1]; 
        }
        MPC->U[dim_U - 1] = MPC->U[dim_U - 2]; // 最后一步力矩沿用，平滑收尾
    }
    // =================================================================

    // 投影梯度下降法 (PGS) 核心求解框架
    for (int iter = 0; iter < QP_MAX_ITER; iter++) {
        for (int i = 0; i < dim_U; i++) {
            float dot_result;
            
            // 四重循环展开，硬件级浮点内积
            arm_dot_prod_f32(&(MPC->H[i * dim_U]), MPC->U, dim_U, &dot_result);
            
            float h_ii = MPC->H[i * dim_U + i];
            float sum = dot_result - (h_ii * MPC->U[i]); // 剥离 H 矩阵当前对角线自乘项

            float u_unconstrained = (-MPC->g[i] - sum) / h_ii;
            
            // 物理极限执行器强行裁切 (执行器保护与防飞车)
            if (u_unconstrained > MPC->u_max) {
                MPC->U[i] = MPC->u_max;
            } else if (u_unconstrained < MPC->u_min) {
                MPC->U[i] = MPC->u_min;
            } else {
                MPC->U[i] = u_unconstrained;
            }
        }
    }

    // 截取最优未来力矩序列中的当前第一步并释放！
    MPC->u_out = MPC->U[0];
    return MPC->u_out;
}
