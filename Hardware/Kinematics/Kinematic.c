#include "Kinematics/Kinematic.h"
#include "DIY_Remote/DIY_Remote.h"
#include <math.h>
#include "arm_math.h"
#include "MYarm_math.h"
#include "Arm.h"

RobotSolution inverse_Angle[2];
RobotSolution inverse_PreAngle[2];
Robo_Target Arm_Kinematic;

/**
 * @brief Ƕȹ淶 [-PI, PI) 
 */
static float normalize_angle(float angle) {
    while (angle > M_PI) angle -= 2.0f * M_PI;
    while (angle < -M_PI) angle += 2.0f * M_PI;
    return angle;
}

void Robo_Kinematic_Init(Robo_Target* TT, float X, float Y, float Z, float YAW, float PITCH, float ROLL)
{
	TT->T_X = X;
	TT->T_Y = Y;
	TT->T_Z = Z;
	TT->T_Yaw_D = YAW;
	TT->T_Pitch_D = PITCH;
	TT->T_Roll_D = ROLL;
}

int ik_solve(float yaw, float pitch, float roll, float q1[3], float q2[3], float eps_sing) {
    float sy = arm_sin_f32(yaw);
    float cy = arm_cos_f32(yaw);
    float sp = arm_sin_f32(pitch);
    float cp = arm_cos_f32(pitch);
    float sr = arm_sin_f32(roll);
    float cr = arm_cos_f32(roll);

    float r11 = cy * cp;
    float r12 = cy * sp * sr - sy * cr;
    float r13 = cy * sp * cr + sy * sr;
    float r21 = sy * cp;
    float r22 = sy * sp * sr + cy * cr;
    float r23 = sy * sp * cr - cy * sr;
    float r33 = cp * cr;

    float c2 = r23;                     
    float s2_sq = r13 * r13 + r33 * r33; 
    if (s2_sq < 0.0f) s2_sq = 0.0f;

    if (s2_sq > eps_sing) {
        float s2 = sqrtf(s2_sq);

        float theta2_1 = atan2f(s2, c2);
        float theta1_1 = atan2f( r33 / s2, -r13 / s2 );
        float theta3_1 = atan2f( -r22 / s2, r21 / s2 );

        float theta2_2 = atan2f(-s2, c2);
        float theta1_2 = theta1_1 + M_PI;
        float theta3_2 = theta3_1 + M_PI;

        theta1_1 = normalize_angle(theta1_1);
        theta2_1 = normalize_angle(theta2_1);
        theta3_1 = normalize_angle(theta3_1);
        theta1_2 = normalize_angle(theta1_2);
        theta2_2 = normalize_angle(theta2_2);
        theta3_2 = normalize_angle(theta3_2);

        q1[0] = theta1_1; q1[1] = theta2_1; q1[2] = theta3_1;
        q2[0] = theta1_2; q2[1] = theta2_2; q2[2] = theta3_2;

        return 2;  
    }
    else {
        if (fabsf(c2 - 1.0f) < eps_sing) {
            q1[1] = 0.0f;
            q1[0] = Arm_Kinematic.Angle4;   
            float sum = atan2f(-r12, r11);
            q1[2] = normalize_angle(sum - q1[0]);
        } else if (fabsf(c2 + 1.0f) < eps_sing) {
            q1[1] = M_PI;
            q1[0] = Arm_Kinematic.Angle4;   
            float ct = arm_cos_f32(Arm_Kinematic.Angle4);
            float st = arm_sin_f32(Arm_Kinematic.Angle4);
            float m00 = -(ct * r11 + st * r21);
            float m10 = -st * r11 + ct * r21;
            q1[2] = atan2f(m10, m00);
            q1[2] = normalize_angle(q1[2]);
        } else {
            return 0; 
        }
        q2[0] = q1[0]; q2[1] = q1[1]; q2[2] = q1[2];
        return 1;
    }
}

int forward_ik(float angle1, float angle2, float angle3, float* X, float* Y, float* Z)
{
	float Transt_Angle2 = angle2 + Pitch_offest;
	float Transt_Angle3 = angle3;
	float L = arm_cos_f32(Transt_Angle2)*L1+arm_cos_f32(Transt_Angle3+angle2)*L2 + Dater_D;
	float H = arm_sin_f32(Transt_Angle2)*L1+arm_sin_f32(Transt_Angle3+angle2)*L2;
	*X = arm_cos_f32(angle1+M_PI_2)*L;
	*Y = arm_sin_f32(angle1+M_PI_2)*L;
	*Z = H;
	return 1;
}

int ik_solve_geometric(float X, float Y, float Z,
                       float q1[3], float q2[3],
                       float eps_sing) {
    float L_target = sqrtf(X * X + Y * Y);
    float angle1;
    if (L_target > eps_sing) {
        angle1 = atan2f(Y, X) - M_PI / 2.0f;   
    } else {
        angle1 = 0.0f;   
    }

    float x = L_target - Dater_D;
    float y = Z;
    float d2 = x * x + y * y;
    float d = sqrtf(d2);

    if (d > L1 + L2 + eps_sing || d < fabsf(L1 - L2) - eps_sing) {
        return 0;   
    }

    float L1sq = L1 * L1, L2sq = L2 * L2;
    float cos_phi = (d2 - L1sq - L2sq) / (2.0f * L1 * L2);
    if (cos_phi > 1.0f) cos_phi = 1.0f;
    if (cos_phi < -1.0f) cos_phi = -1.0f;

    float sin_phi_sq = 1.0f - cos_phi * cos_phi;
    if (sin_phi_sq < 0.0f) sin_phi_sq = 0.0f;

    float phi_atan = atan2f(y, x);   

    if (sin_phi_sq > eps_sing) {
        float sin_phi = sqrtf(sin_phi_sq);
        float phi = atan2f(sin_phi, cos_phi);   

        float delta1 = atan2f(L2 * sin_phi, L1 + L2 * cos_phi);
        float alpha1 = phi_atan - delta1;
        float beta1 = alpha1 + phi;

        float delta2 = atan2f(L2 * (-sin_phi), L1 + L2 * cos_phi);
        float alpha2 = phi_atan - delta2;
        float beta2 = alpha2 - phi;

        float angle2_1 = alpha1 - Pitch_offest;
        float angle3_1 = beta1 - alpha1 + Pitch_offest;
        float angle2_2 = alpha2 - Pitch_offest;
        float angle3_2 = beta2 - alpha2 + Pitch_offest;

        q1[0] = normalize_angle(angle1);
        q1[1] = normalize_angle(angle2_1);
        q1[2] = normalize_angle(angle3_1);
        q2[0] = normalize_angle(angle1);
        q2[1] = normalize_angle(angle2_2);
        q2[2] = normalize_angle(angle3_2);

        return 2;
    } else {
        float delta = atan2f(0.0f, L1 + L2 * cos_phi);   
        float alpha = phi_atan - delta;
        float beta = alpha + acosf(cos_phi);            

        float angle2 = alpha - Pitch_offest;
        float angle3 = beta - alpha + Pitch_offest;

        q1[0] = normalize_angle(angle1);
        q1[1] = normalize_angle(angle2);
        q1[2] = normalize_angle(angle3);
        q2[0] = q1[0]; q2[1] = q1[1]; q2[2] = q1[2];

        return 1;
    }
}

void ARM_Kinematics()
{
	  ik_solve_geometric(Arm_Kinematic.T_X, Arm_Kinematic.T_Y, Arm_Kinematic.T_Z, inverse_PreAngle[0].angle, inverse_PreAngle[1].angle, 1e-6);
	  if(inverse_PreAngle[0].angle[0] <= Max_limit_Arm[0] && inverse_PreAngle[0].angle[0] >= Min_limit_Arm[0] &&
		 inverse_PreAngle[0].angle[1] <= -Min_limit_Arm[1] && inverse_PreAngle[0].angle[1] >= -Max_limit_Arm[1] &&   
		 inverse_PreAngle[0].angle[2] <= -Min_limit_Arm[2] && inverse_PreAngle[0].angle[2] >= -Max_limit_Arm[2])   
	  {
		 Arm_Kinematic.connection1.angle[0] = inverse_PreAngle[0].angle[0];
		 Arm_Kinematic.connection1.angle[1] = inverse_PreAngle[0].angle[1];
		 Arm_Kinematic.connection1.angle[2] = inverse_PreAngle[0].angle[2];
		 if(inverse_PreAngle[1].angle[0] <= Max_limit_Arm[0] && inverse_PreAngle[1].angle[0] >= Min_limit_Arm[0] &&
			inverse_PreAngle[1].angle[1] <= -Min_limit_Arm[1] && inverse_PreAngle[1].angle[1] >= -Max_limit_Arm[1] &&   
			inverse_PreAngle[1].angle[2] <= -Min_limit_Arm[2] && inverse_PreAngle[1].angle[2] >= -Max_limit_Arm[2])   
		 {
			if(fabs(inverse_PreAngle[0].angle[0] - Arm_Kinematic.Angle1) * 0.2f
             + fabs(inverse_PreAngle[0].angle[1] - Arm_Kinematic.Angle2) * 0.3f
             + fabs(inverse_PreAngle[0].angle[2] - Arm_Kinematic.Angle3) * 0.5f>=
			   fabs(inverse_PreAngle[1].angle[0] - Arm_Kinematic.Angle1) * 0.2f
             + fabs(inverse_PreAngle[1].angle[1] - Arm_Kinematic.Angle2) * 0.3f
             + fabs(inverse_PreAngle[1].angle[2] - Arm_Kinematic.Angle3) * 0.5f)
			{
				Arm_Kinematic.connection1.angle[0] = inverse_PreAngle[1].angle[0];
				Arm_Kinematic.connection1.angle[1] = inverse_PreAngle[1].angle[1];
				Arm_Kinematic.connection1.angle[2] = inverse_PreAngle[1].angle[2];
			}
			else
			{
				Arm_Kinematic.connection1.angle[0] = inverse_PreAngle[0].angle[0];
				Arm_Kinematic.connection1.angle[1] = inverse_PreAngle[0].angle[1];
				Arm_Kinematic.connection1.angle[2] = inverse_PreAngle[0].angle[2];
			}
		 }
		 Arm_Kinematic.X_InvFlag = 1;
	  }
	  else if(inverse_PreAngle[1].angle[0] <= Max_limit_Arm[0] && inverse_PreAngle[1].angle[0] >= Min_limit_Arm[0] &&
			  inverse_PreAngle[1].angle[1] <= -Min_limit_Arm[1] && inverse_PreAngle[1].angle[1] >= -Max_limit_Arm[1] &&   
			  inverse_PreAngle[1].angle[2] <= -Min_limit_Arm[2] && inverse_PreAngle[1].angle[2] >= -Max_limit_Arm[2])   
	 {
		Arm_Kinematic.connection1.angle[0] = inverse_PreAngle[1].angle[0];
		Arm_Kinematic.connection1.angle[1] = inverse_PreAngle[1].angle[1];
		Arm_Kinematic.connection1.angle[2] = inverse_PreAngle[1].angle[2];
		Arm_Kinematic.X_InvFlag = 1;
	} else
		Arm_Kinematic.X_InvFlag = 0;
	 forward_ik(Arm_Kinematic.connection1.angle[0], Arm_Kinematic.connection1.angle[1], Arm_Kinematic.connection1.angle[2], &Arm_Kinematic.X,&Arm_Kinematic.Y,&Arm_Kinematic.Z);
	if(Arm_Kinematic.X_InvFlag)
	{
		ik_solve(Arm_Kinematic.T_Yaw_D - Arm_Kinematic.connection1.angle[0], Arm_Kinematic.T_Pitch_D, Arm_Kinematic.T_Roll_D, inverse_Angle[0].angle, inverse_Angle[1].angle, 1e-6);
		
		if(inverse_Angle[0].angle[1] <= Max_limit_Arm[4] && inverse_Angle[0].angle[1] >= Min_limit_Arm[4])
		{
			Arm_Kinematic.connection2.angle[0] = inverse_Angle[0].angle[0];
			Arm_Kinematic.connection2.angle[1] = inverse_Angle[0].angle[1];
			Arm_Kinematic.connection2.angle[2] = inverse_Angle[0].angle[2];
			
			if(inverse_Angle[1].angle[0] <= Max_limit_Arm[3] && inverse_Angle[1].angle[0] >= Min_limit_Arm[3] &&
			   inverse_Angle[1].angle[1] <= Max_limit_Arm[4] && inverse_Angle[1].angle[1] >= Min_limit_Arm[4] &&
			   inverse_Angle[1].angle[2] <= Max_limit_Arm[5] && inverse_Angle[1].angle[2] >= Min_limit_Arm[5])
			{
				float delta0 = fabs(get_relative_pos(inverse_Angle[0].angle[0], Arm_Kinematic.Angle4, PI, -PI)) * 0.3f
							 + fabs(get_relative_pos(inverse_Angle[0].angle[1], Arm_Kinematic.Angle5, PI, -PI)) * 0.3f
							 + fabs(get_relative_pos(inverse_Angle[0].angle[2], Arm_Kinematic.Angle6, PI, -PI)) * 0.3f;
				float delta1 = fabs(get_relative_pos(inverse_Angle[1].angle[0], Arm_Kinematic.Angle4, PI, -PI)) * 0.3f
							 + fabs(get_relative_pos(inverse_Angle[1].angle[1], Arm_Kinematic.Angle5, PI, -PI)) * 0.3f
							 + fabs(get_relative_pos(inverse_Angle[1].angle[2], Arm_Kinematic.Angle6, PI, -PI)) * 0.3f;
				if(delta0 >= delta1)
				{
					Arm_Kinematic.connection2.angle[0] = inverse_Angle[1].angle[0];
					Arm_Kinematic.connection2.angle[1] = inverse_Angle[1].angle[1];
					Arm_Kinematic.connection2.angle[2] = inverse_Angle[1].angle[2];
				}
			}
			Arm_Kinematic.A_InvFlag = 1;
		}
		else if(inverse_Angle[1].angle[1] <= Max_limit_Arm[4] && inverse_Angle[1].angle[1] >= Min_limit_Arm[4])
		{
			Arm_Kinematic.connection2.angle[0] = inverse_Angle[1].angle[0];
			Arm_Kinematic.connection2.angle[1] = inverse_Angle[1].angle[1];
			Arm_Kinematic.connection2.angle[2] = inverse_Angle[1].angle[2];
			Arm_Kinematic.A_InvFlag = 1;
		}
		else
		{
			Arm_Kinematic.A_InvFlag = 0;
		}
	}
	if(Arm_Kinematic.X_InvFlag&&Arm_Kinematic.A_InvFlag)
	{
		if(fabs(Arm_Kinematic.connection1.angle[0] - Arm_Kinematic.Angle1)<0.3f&&
		   fabs(Arm_Kinematic.connection1.angle[1] - Arm_Kinematic.Angle2)<0.3f&&
		   fabs(Arm_Kinematic.connection1.angle[2] - Arm_Kinematic.Angle3)<0.3f)
		{
			Arm_Kinematic.Angle1 = Arm_Kinematic.connection1.angle[0];
			Arm_Kinematic.Angle2 = Arm_Kinematic.connection1.angle[1];
			Arm_Kinematic.Angle3 = Arm_Kinematic.connection1.angle[2];
			Arm_Kinematic.Angle4 = Arm_Kinematic.connection2.angle[0];
			Arm_Kinematic.Angle5 = Arm_Kinematic.connection2.angle[1];
			Arm_Kinematic.Angle6 = Arm_Kinematic.connection2.angle[2];
		}
	}
}

void ARM_Kinematics_PC(void)
{
        
		Arm_Kinematic.IN_Yaw = mapping_joints.Ref_Angle[3] - arm_ctrl.joints[3].offset - arm_ctrl.joints[0].set_pos;
		Arm_Kinematic.IN_Pitch = mapping_joints.Ref_Angle[4] - arm_ctrl.joints[4].offset - 1.5707f;
		Arm_Kinematic.IN_Roll = mapping_joints.Ref_Angle[5];
		ik_solve(Arm_Kinematic.IN_Yaw, Arm_Kinematic.IN_Roll, Arm_Kinematic.IN_Pitch, inverse_Angle[0].angle, inverse_Angle[1].angle, 1e-6);
		
		if(inverse_Angle[0].angle[0] <= Max_limit_Arm[3] && inverse_Angle[0].angle[0] >= Min_limit_Arm[3] &&
		   inverse_Angle[0].angle[1] <= Max_limit_Arm[4] && inverse_Angle[0].angle[1] >= Min_limit_Arm[4] &&
           inverse_Angle[0].angle[2] <= Max_limit_Arm[5] && inverse_Angle[0].angle[2] >= Min_limit_Arm[5])
		{
			Arm_Kinematic.connection2.angle[0] = inverse_Angle[0].angle[0];
			Arm_Kinematic.connection2.angle[1] = inverse_Angle[0].angle[1];
			Arm_Kinematic.connection2.angle[2] = inverse_Angle[0].angle[2];
			
			if(inverse_Angle[1].angle[0] <= Max_limit_Arm[3] && inverse_Angle[1].angle[0] >= Min_limit_Arm[3] &&
			   inverse_Angle[1].angle[1] <= Max_limit_Arm[4] && inverse_Angle[1].angle[1] >= Min_limit_Arm[4] &&
			   inverse_Angle[1].angle[2] <= Max_limit_Arm[5] && inverse_Angle[1].angle[2] >= Min_limit_Arm[5])
			{
				float delta0 = fabs(inverse_Angle[0].angle[0] - Arm_Kinematic.Angle4) * 0.3f
							 + fabs(inverse_Angle[0].angle[1] - Arm_Kinematic.Angle5) * 0.4f
							 + fabs(inverse_Angle[0].angle[2] - Arm_Kinematic.Angle6) * 0.3f;
				float delta1 = fabs(inverse_Angle[1].angle[0] - Arm_Kinematic.Angle4) * 0.3f
							 + fabs(inverse_Angle[1].angle[1] - Arm_Kinematic.Angle5) * 0.4f
							 + fabs(inverse_Angle[1].angle[2] - Arm_Kinematic.Angle6) * 0.3f;
				if(delta0 >= delta1)
				{
					Arm_Kinematic.connection2.angle[0] = inverse_Angle[1].angle[0];
					Arm_Kinematic.connection2.angle[1] = inverse_Angle[1].angle[1];
					Arm_Kinematic.connection2.angle[2] = inverse_Angle[1].angle[2];
				}
			}
			Arm_Kinematic.A_InvFlag = 1;
		}
		else if(inverse_Angle[1].angle[0] <= Max_limit_Arm[3] && inverse_Angle[1].angle[0] >= Min_limit_Arm[3] &&
				inverse_Angle[1].angle[1] <= Max_limit_Arm[4] && inverse_Angle[1].angle[1] >= Min_limit_Arm[4] &&
				inverse_Angle[1].angle[2] <= Max_limit_Arm[5] && inverse_Angle[1].angle[2] >= Min_limit_Arm[5])
		{
			Arm_Kinematic.connection2.angle[0] = inverse_Angle[1].angle[0];
			Arm_Kinematic.connection2.angle[1] = inverse_Angle[1].angle[1];
			Arm_Kinematic.connection2.angle[2] = inverse_Angle[1].angle[2];
			Arm_Kinematic.A_InvFlag = 1;
		}
		else
		{
			Arm_Kinematic.A_InvFlag = 0;
		}
//	}
	if(Arm_Kinematic.A_InvFlag)
	{
		if(
		   fabs(get_relative_pos(Arm_Kinematic.connection2.angle[0], Arm_Kinematic.Angle4, PI, -PI))<3.0f&&
		   fabs(get_relative_pos(Arm_Kinematic.connection2.angle[1], Arm_Kinematic.Angle5, PI, -PI))<2.8f&&
		   fabs(get_relative_pos(Arm_Kinematic.connection2.angle[2], Arm_Kinematic.Angle6, PI, -PI))<3.0f)
		{
			Arm_Kinematic.Angle1 = Arm_Kinematic.connection1.angle[0];
			Arm_Kinematic.Angle2 = Arm_Kinematic.connection1.angle[1];
			Arm_Kinematic.Angle3 = Arm_Kinematic.connection1.angle[2];
			Arm_Kinematic.Angle4 = Arm_Kinematic.connection2.angle[0];
			Arm_Kinematic.Angle5 = Arm_Kinematic.connection2.angle[1];
			Arm_Kinematic.Angle6 = Arm_Kinematic.connection2.angle[2];
		}
	}
}
