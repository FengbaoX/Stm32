#ifndef _ARM_MATH_H_
#define _ARM_MATH_H_

#include <stdint.h>
#include "Arm.h"

//#define PI                    3.14159265358979f
#define TWO_PI                (2.0f * PI)
#define MG2006_ENCODER_RES    294911.0f

#define YAW_FIRST             (-2.9089f)
#define YAW_LAST              (2.26385f)
#define LUT_SIZE              26
#define MAX_SPEED_RAD_PER_MS 0.001f // ÿ


typedef struct {
    float start_pos[JOINT_NUM];  
    float target_pos[JOINT_NUM]; 
    float total_diff[JOINT_NUM]; 
    
    uint32_t total_steps;        
    uint32_t current_step;       
    bool is_moving;              
} TrajectoryState_t;


float wrap_yaw(float yaw);
float get_relative_pos(float angle, float Target,
                       float MAX_Encoder, float MIN_Encoder);
float get_pitch_limit_by_yaw(float yaw);
float constrain_pitch_dynamic(float target_pitch, float yaw, int is_upper);

void joint_trajectory_interpolation(void);
float get_pitch2_limit_by_pitch1(float pitch1, uint8_t is_up);

#endif
