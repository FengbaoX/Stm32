#include "arm_math.h"
#include "MYarm_math.h"
#include "Arm.h"

TrajectoryState_t traj = {0};

float limit_YawTo_Pitch[2][LUT_SIZE] = {
    {-2.5329,   -2.3937,   -2.1989,   -1.9148,   -1.5473,   -0.6307,   -0.5360,   -0.4905,   -0.4602,   -0.4423,   -0.3542,   -0.1837,   -0.0701,    0.0701,    0.1837,    0.2708,    0.3655,    0.4499,    0.4602,    0.5133,    0.5701,    0.6799, 1.5511,    1.9564,    2.1951,    2.2639},
    {0.1672,    0.0905,   -0.2499,   -0.2490,    0.2847,    0.1247,    0.2247,    0.2247,    0.2247,    0.2247,    0.2247,   0.1227,    0.1227,    0.1227,    0.1227,    0.1227,    0.2260,    0.2260,    0.2260,    0.2260,    -0.1819,    0.1260, 0.1860,   -0.2506,   -0.2499,    0.0673}
};

float wrap_yaw(float yaw) {
    yaw = fmodf(yaw, TWO_PI);
    if (yaw >= PI)      yaw -= TWO_PI;
    else if (yaw < -PI) yaw += TWO_PI;
    return yaw;
}

float get_pitch_limit_by_yaw(float yaw) {
    yaw = wrap_yaw(yaw);
    if (yaw >= YAW_FIRST && yaw <= YAW_LAST) {
        for (int i = 0; i < LUT_SIZE - 1; i++) {
            if (yaw < limit_YawTo_Pitch[0][i] || yaw > limit_YawTo_Pitch[0][i+1])
                continue;
            float t = (yaw - limit_YawTo_Pitch[0][i]) / (limit_YawTo_Pitch[0][i+1] - limit_YawTo_Pitch[0][i]);
            return limit_YawTo_Pitch[1][i] + t * (limit_YawTo_Pitch[1][i+1] - limit_YawTo_Pitch[1][i]);
        }
    }

    float gap = YAW_FIRST + TWO_PI - YAW_LAST;
    float t = (yaw > YAW_LAST) ? (yaw - YAW_LAST) / gap : (yaw + TWO_PI - YAW_LAST) / gap;
    if (t < 0.0f) t = 0.0f;
    if (t > 1.0f) t = 1.0f;
    return limit_YawTo_Pitch[1][LUT_SIZE-1] + t * (limit_YawTo_Pitch[1][0] - limit_YawTo_Pitch[1][LUT_SIZE-1]);
}
float get_pitch2_limit_by_pitch1(float pitch1, uint8_t is_up){
	float diff = pitch1;
	if(is_up)
		return -1.0f-diff;
	else
		return 0;
}

float constrain_pitch_dynamic(float target_pitch, float yaw, int is_upper) {
    float limit = get_pitch_limit_by_yaw(yaw);
    if(limit > target_pitch) return limit;
    else return arm_ctrl.joints[1].set_pos;
}

/**
 * @brief 解决角度环过零问题（使用 MIN / MAX 边界）
 * @param angle       当前角度值
 * @param Target      目标角度值
 * @param MAX_Encoder 编码器最大值（一圈上限）
 * @param MIN_Encoder 编码器最小值（一圈下限）
 * @return            过零处理后的最短路径误差（带符号）
 */
float get_relative_pos(float angle, float Target,
                       float MAX_Encoder, float MIN_Encoder)
{
    float range = MAX_Encoder - MIN_Encoder;   // 一圈总量
    float diff = Target - angle;

    // 环形最短路径：若差值超过半圈，则反向走更近
    if (diff > range * 0.5f) {
        diff -= range;
    } else if (diff < -range * 0.5f) {
        diff += range;
    }

    return diff;
}

void joint_trajectory_interpolation(void) {
    float max_abs_diff = 0.0f;
    float diffs[6] = {0};
    
    // 定义前三轴和末端三轴的最大速度（弧度/毫秒）
    // 假设 MAX_SPEED_RAD_PER_MS 为前三轴基准速度
    float max_speeds[6] = {
        MAX_SPEED_RAD_PER_MS * 2.5f,         // 轴0 (Base)
        MAX_SPEED_RAD_PER_MS * 1.5,         // 轴1
        MAX_SPEED_RAD_PER_MS * 1.5,         // 轴2
        MAX_SPEED_RAD_PER_MS * 6.0f, // 轴3 (末端快10倍)
        MAX_SPEED_RAD_PER_MS * 6.0f, // 轴4 (末端快10倍)
        MAX_SPEED_RAD_PER_MS * 7.0f  // 轴5 (末端快10倍)
    };

    // 1. 计算每个关节的偏差，并找出全局最大偏差（用于末端贴合判断）
    for (uint8_t i = 0; i < 6; i++) {
        if (i == 0 || i == 3 || i == 5) { 
            // 连续旋转轴，走最短相对路径
            diffs[i] = get_relative_pos(arm_ctrl.joints[i].target_pos, arm_ctrl.joints[i].set_pos, PI, -PI);
        } else { 
            // 受限轴，直接相减
            diffs[i] = arm_ctrl.joints[i].set_pos - arm_ctrl.joints[i].target_pos;
        }

        // 依然记录绝对误差最大值，用于判断是否已经到达终点
        if (fabsf(diffs[i]) > max_abs_diff) {
            max_abs_diff = fabsf(diffs[i]);
        }
    }

    // 2. 比例跟随与多轴速度联动计算
    if (max_abs_diff < 0.0001f) {
        // 误差极小，直接贴合，消除浮点抖动
        for (uint8_t i = 0; i < 6; i++) {
            arm_ctrl.joints[i].target_pos = arm_ctrl.joints[i].set_pos;
        }
    } else {
        // 初始化当前帧的缩放系数为 1.0（全速运动）
        float scale_factor = 1.0f; 
        
        // 核心改动：遍历所有轴，寻找最严重的超速短板
        for (uint8_t i = 0; i < 6; i++) {
            float abs_diff = fabsf(diffs[i]);
            // 如果某一个轴的偏差超过了它自身允许的最大单步速度
            if (abs_diff > max_speeds[i]) {
                // 计算该轴所需的降速比例
                float joint_scale = max_speeds[i] / abs_diff;
                // 谁的降速需求最严格（比例最小），就用谁的
                if (joint_scale < scale_factor) {
                    scale_factor = joint_scale;
                }
            }
        }

        // 所有关节乘以相同的缩放系数！
        // 即使末端轴速度上限高，当它们与慢轴联动时，也会按比例自动配合慢轴。
        // 反之，当只有末端轴在动时，它们能跑到10倍的高速。
        for (uint8_t i = 0; i < 6; i++) {
            arm_ctrl.joints[i].target_pos += diffs[i] * scale_factor;
        }
    }

    // 3. 动态安全防撞限位（绝对不能省）
    // arm_ctrl.joints[1].target_pos = constrain_pitch_dynamic(...);
}

