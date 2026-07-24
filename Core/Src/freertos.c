/* USER CODE BEGIN Header */
/**
  ******************************************************************************
  * File Name          : freertos.c
  * Description        : Code for freertos applications
  ******************************************************************************
  * @attention
  *
  * Copyright (c) 2025 STMicroelectronics.
  * All rights reserved.
  *
  * This software is licensed under terms that can be found in the LICENSE file
  * in the root directory of this software component.
  * If no LICENSE file comes with this software, it is provided AS-IS.
  *
  ******************************************************************************
  */
/* USER CODE END Header */

/* Includes ------------------------------------------------------------------*/
#include "FreeRTOS.h"
#include "task.h"
#include "main.h"
#include "FreeRTOS.h"
#include "cmsis_os2.h"

/* Private includes ----------------------------------------------------------*/
/* USER CODE BEGIN Includes */
#include "Damiao/damiao.h"
#include "Arm.h"
#include "stdio.h"
#include "Kinematics/Kinematic.h"
#include "Bsp_DBUS/uart_bsp.h"
/* USER CODE END Includes */

/* Private typedef -----------------------------------------------------------*/
typedef StaticTask_t osStaticThreadDef_t;
typedef StaticSemaphore_t osStaticSemaphoreDef_t;
/* USER CODE BEGIN PTD */

/* USER CODE END PTD */

/* Private define ------------------------------------------------------------*/
/* USER CODE BEGIN PD */

/* USER CODE END PD */

/* Private macro -------------------------------------------------------------*/
/* USER CODE BEGIN PM */

/* USER CODE END PM */

/* Private variables ---------------------------------------------------------*/
/* USER CODE BEGIN Variables */

/* USER CODE END Variables */
/* Definitions for defaultTask */
osThreadId_t defaultTaskHandle;
const osThreadAttr_t defaultTask_attributes = {
  .name = "defaultTask",
  .stack_size = 128 * 4,
  .priority = (osPriority_t) osPriorityNormal,
};
/* Definitions for imuTempCtrl */
osThreadId_t imuTempCtrlHandle;
uint32_t imuTempCtrlBuffer[ 1024 ];
osStaticThreadDef_t imuTempCtrlControlBlock;
const osThreadAttr_t imuTempCtrl_attributes = {
  .name = "imuTempCtrl",
  .cb_mem = &imuTempCtrlControlBlock,
  .cb_size = sizeof(imuTempCtrlControlBlock),
  .stack_mem = &imuTempCtrlBuffer[0],
  .stack_size = sizeof(imuTempCtrlBuffer),
  .priority = (osPriority_t) osPriorityHigh,
};
/* Definitions for myARMTask */
osThreadId_t myARMTaskHandle;
uint32_t myARMTaskBuffer[ 256 ];
osStaticThreadDef_t myARMTaskControlBlock;
const osThreadAttr_t myARMTask_attributes = {
  .name = "myARMTask",
  .cb_mem = &myARMTaskControlBlock,
  .cb_size = sizeof(myARMTaskControlBlock),
  .stack_mem = &myARMTaskBuffer[0],
  .stack_size = sizeof(myARMTaskBuffer),
  .priority = (osPriority_t) osPriorityAboveNormal7,
};
/* Definitions for myDamiao */
osThreadId_t myDamiaoHandle;
uint32_t myDamiaoBuffer[ 128 ];
osStaticThreadDef_t myDamiaoControlBlock;
const osThreadAttr_t myDamiao_attributes = {
  .name = "myDamiao",
  .cb_mem = &myDamiaoControlBlock,
  .cb_size = sizeof(myDamiaoControlBlock),
  .stack_mem = &myDamiaoBuffer[0],
  .stack_size = sizeof(myDamiaoBuffer),
  .priority = (osPriority_t) osPriorityNormal1,
};
/* Definitions for myVofa */
osThreadId_t myVofaHandle;
const osThreadAttr_t myVofa_attributes = {
  .name = "myVofa",
  .stack_size = 128 * 4,
  .priority = (osPriority_t) osPriorityBelowNormal,
};
/* Definitions for myKinematicTask */
osThreadId_t myKinematicTaskHandle;
const osThreadAttr_t myKinematicTask_attributes = {
  .name = "myKinematicTask",
  .stack_size = 512 * 4,
  .priority = (osPriority_t) osPriorityNormal,
};
/* Definitions for imuBinarySem01 */
osSemaphoreId_t imuBinarySem01Handle;
osStaticSemaphoreDef_t myBinarySem01ControlBlock;
const osSemaphoreAttr_t imuBinarySem01_attributes = {
  .name = "imuBinarySem01",
  .cb_mem = &myBinarySem01ControlBlock,
  .cb_size = sizeof(myBinarySem01ControlBlock),
};

/* Private function prototypes -----------------------------------------------*/
/* USER CODE BEGIN FunctionPrototypes */

/* USER CODE END FunctionPrototypes */

void StartDefaultTask(void *argument);
void IMU_TempCtrlTask(void *argument);
void Arm_Task(void *argument);
void Damiao_Send(void *argument);
void StartVofaTask(void *argument);
void StartKinematicTask(void *argument);

void MX_FREERTOS_Init(void); /* (MISRA C 2004 rule 8.1) */

/* Hook prototypes */
void configureTimerForRunTimeStats(void);
unsigned long getRunTimeCounterValue(void);

/* USER CODE BEGIN 1 */
/* Functions needed when configGENERATE_RUN_TIME_STATS is on */
__weak void configureTimerForRunTimeStats(void)
{

}

__weak unsigned long getRunTimeCounterValue(void)
{
return 0;
}
/* USER CODE END 1 */

/**
  * @brief  FreeRTOS initialization
  * @param  None
  * @retval None
  */
void MX_FREERTOS_Init(void) {
  /* USER CODE BEGIN Init */

  /* USER CODE END Init */

  /* USER CODE BEGIN RTOS_MUTEX */
  /* add mutexes, ... */
  /* USER CODE END RTOS_MUTEX */

  /* Create the semaphores(s) */
  /* creation of imuBinarySem01 */
  imuBinarySem01Handle = osSemaphoreNew(1, 1, &imuBinarySem01_attributes);

  /* USER CODE BEGIN RTOS_SEMAPHORES */
  /* add semaphores, ... */
  /* USER CODE END RTOS_SEMAPHORES */

  /* USER CODE BEGIN RTOS_TIMERS */
  /* start timers, add new ones, ... */
  /* USER CODE END RTOS_TIMERS */

  /* USER CODE BEGIN RTOS_QUEUES */
  /* add queues, ... */
  /* USER CODE END RTOS_QUEUES */

  /* Create the thread(s) */
  /* creation of defaultTask */
  defaultTaskHandle = osThreadNew(StartDefaultTask, NULL, &defaultTask_attributes);

  /* creation of imuTempCtrl */
  imuTempCtrlHandle = osThreadNew(IMU_TempCtrlTask, NULL, &imuTempCtrl_attributes);

  /* creation of myARMTask */
  myARMTaskHandle = osThreadNew(Arm_Task, NULL, &myARMTask_attributes);

  /* creation of myDamiao */
  myDamiaoHandle = osThreadNew(Damiao_Send, NULL, &myDamiao_attributes);

  /* creation of myVofa */
  myVofaHandle = osThreadNew(StartVofaTask, NULL, &myVofa_attributes);

  /* creation of myKinematicTask */
  myKinematicTaskHandle = osThreadNew(StartKinematicTask, NULL, &myKinematicTask_attributes);

  /* USER CODE BEGIN RTOS_THREADS */
  /* add threads, ... */
  /* USER CODE END RTOS_THREADS */

  /* USER CODE BEGIN RTOS_EVENTS */
  /* add events, ... */
  /* USER CODE END RTOS_EVENTS */

}

/* USER CODE BEGIN Header_StartDefaultTask */
/**
  * @brief  Function implementing the defaultTask thread.
  * @param  argument: Not used
  * @retval None
  */
/* USER CODE END Header_StartDefaultTask */
void StartDefaultTask(void *argument)
{
  /* USER CODE BEGIN StartDefaultTask */
  /* Infinite loop */
  for(;;)
  {
    osDelay(10);
  }
  /* USER CODE END StartDefaultTask */
}

/* USER CODE BEGIN Header_IMU_TempCtrlTask */
/**
* @brief Function implementing the imuTempCtrl thread.
* @param argument: Not used
* @retval None
*/
/* USER CODE END Header_IMU_TempCtrlTask */
__weak void IMU_TempCtrlTask(void *argument)
{
  /* USER CODE BEGIN IMU_TempCtrlTask */
  /* Infinite loop */
  for(;;)
  {
    osDelay(1);
  }
  /* USER CODE END IMU_TempCtrlTask */
}

/* USER CODE BEGIN Header_Arm_Task */
/**
* @brief Function implementing the myARMTask thread.
* @param argument: Not used
* @retval None
*/
/* USER CODE END Header_Arm_Task */
__weak void Arm_Task(void *argument)
{
  /* USER CODE BEGIN Arm_Task */
  /* Infinite loop */
  for(;;)
  {
    osDelay(1);
  }
  /* USER CODE END Arm_Task */
}

/* USER CODE BEGIN Header_Damiao_Send */
/**
* @brief Function implementing the myDamiao thread.
* @param argument: Not used
* @retval None
*/
/* USER CODE END Header_Damiao_Send */
__weak void Damiao_Send(void *argument)
{
  /* USER CODE BEGIN Damiao_Send */
  /* Infinite loop */
  for(;;)
  {
    osDelay(1);
  }
  /* USER CODE END Damiao_Send */
}

/* USER CODE BEGIN Header_StartVofaTask */
/**
* @brief Function implementing the myVofa thread.
* @param argument: Not used
* @retval None
*/
/* USER CODE END Header_StartVofaTask */
void StartVofaTask(void *argument)
{
  /* USER CODE BEGIN StartVofaTask */
  /* Infinite loop */
  for(;;)
  {
	  printf("%f,%f\n", Joint2_Pitch1_DM8009.position, arm_ctrl.joint_SMCStructure[1].u);
    osDelay(1);
  }
  /* USER CODE END StartVofaTask */
}

/* USER CODE BEGIN Header_StartKinematicTask */
/**
* @brief Function implementing the myKinematicTask thread.
* @param argument: Not used
* @retval None
*/
/* USER CODE END Header_StartKinematicTask */
void StartKinematicTask(void *argument)
{
  /* USER CODE BEGIN StartKinematicTask */
	Robo_Kinematic_Init(&Arm_Kinematic, 0.0f, 22.17f, 20.5f, 0, 0, -1.57079);
  /* Infinite loop */
  for(;;)
  {
	  if(Infantry_Mode == PC_Control)
	  {
		ARM_Kinematics_PC();
	  }
	  else
	  {
		ARM_Kinematics();
	  }
	  
    osDelay(1);
  }
  /* USER CODE END StartKinematicTask */
}

/* Private application code --------------------------------------------------*/
/* USER CODE BEGIN Application */

/* USER CODE END Application */

